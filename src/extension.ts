import * as vscode from 'vscode';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { execFile } from 'child_process';

const FENCE = '`'.repeat(3);
const DEFAULT_MODEL = 'qwen2.5-coder:1.5b';

// Step 1: decide if the request is clear enough, or if one question is needed
const CLARIFY_PROMPT =
  'You read a request from a person with no technical background who wants a small program or a simple web page. ' +
  'Decide if the request has enough detail. ' +
  'If it is clear enough, reply with exactly one word: CLEAR. ' +
  'If an important detail is missing, such as what it is for or what data to use, ' +
  'reply with ONE short, friendly question in plain words that ends with a question mark. ' +
  'Never ask about technical choices like programming languages. Never ask more than one question. ' +
  'Examples: ' +
  'Request "add up a list of prices" -> CLEAR. ' +
  'Request "make a website" -> What is the website for? ' +
  'Request "make an app" -> What should the app help you do? ' +
  'Request "count the words in a sentence" -> CLEAR.';

// The plan prompt tells the AI what Aena can really do, so it does not give generic advice
const PLAN_PROMPT =
  'You help people with no technical background. You are going to build ONE small thing for them: ' +
  'either a small Python program that runs on their computer, or a single simple web page. ' +
  'In 2 to 4 short, simple sentences, explain what you will build and what it will show or do. ' +
  'No jargon and no code. Never suggest website builders, domain names, hosting, or signing up for anything.';

const CODE_PROMPT =
  'Write one complete, simple Python 3 program for the request, using only the standard library. ' +
  'Rules: ' +
  '(1) Use clear variable names and correct spelling. Money is a "price", never a "prize"; call the final amount total_price. ' +
  '(2) If the request has no data, make up a small realistic sample at the top: a dictionary that maps each item name to its own different price. ' +
  '(3) Loop over the data, print each item, then print the final result clearly. ' +
  '(4) Do not copy these rules into comments. ' +
  '(5) Put the whole program inside one block that starts with a line of ' + FENCE + 'python and ends with a line of ' + FENCE + '. ' +
  'Write nothing outside that block.';

const WEB_CODE_PROMPT =
  'Write one complete web page as a single HTML file for the request. ' +
  'Rules'+
    '(1) Put all the styling inside a style tag in the same file. Do not use any external files, links, scripts, fonts or images. ' +
    '(2) Write real, friendly sample text based on the request. For example, for a bakery: a name, a short welcome, a menu with prices, and opening hours. Do not invent an address, phone number or email. ' +
  '(3) Make it look clean: centered content, a readable font, soft colors, and some spacing. ' +
  '(4) Do not copy these rules into the page. ' +
  '(5) Put the whole file inside one block that starts with a line of ' + FENCE + 'html and ends with a line of ' + FENCE + '. ' +
  'Write nothing outside that block.';

const EXPLAIN_PROMPT =
  'You explain results to a non-technical person in 2 to 3 simple sentences. No jargon. ' +
  'You are told whether the program had an error. If it ran without errors, the program worked: ' +
  'say what it did and repeat the result. Only say something went wrong if you are told there was an error. ' +
  'Never tell the person to change the code.';

// Reads the model name from the Aena Build setting
function getModel(): string {
  return vscode.workspace.getConfiguration('aenaBuild').get<string>('model') || DEFAULT_MODEL;
}

// Our own code (not the small AI) decides if the person wants a web page
function isWebsiteRequest(request: string): boolean {
  return /\b(website|web ?site|web ?page|landing page|home ?page|html)\b/i.test(request);
}

// Sends a message to the AI running on your computer (Ollama) and returns its answer
async function askAI(system: string, user: string): Promise<string> {
  const res = await (globalThis as any).fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: getModel(),
      stream: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ]
    })
  });
  if (!res.ok) {
    throw new Error('The AI answered with an error: ' + res.status);
  }
  const data = await res.json();
  return data.message.content;
}

// Takes only the code from the AI's answer and drops any extra talking
function cleanCode(text: string, kind: 'python' | 'html'): string {
  const fenced = text.match(new RegExp(FENCE + '[a-zA-Z]*\\n([\\s\\S]*?)' + FENCE));
  if (fenced) {
    return fenced[1].trim();
  }
  if (kind === 'html') {
    const page = text.match(/<!DOCTYPE[\s\S]*<\/html>/i) || text.match(/<html[\s\S]*<\/html>/i);
    if (page) {
      return page[0].trim();
    }
  }
  return text
    .split('\n')
    .filter(line => !line.trim().startsWith(FENCE))
    .join('\n')
    .trim();
}

// Shows a progress message while the AI works
function thinking<T>(title: string, work: () => Promise<T>): Thenable<T> {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title },
    work
  );
}

// Returns a question if the AI thinks something important is missing, otherwise null
function extractQuestion(reply: string): string | null {
  const text = reply.trim();
  if (!text || /^clear\b/i.test(text)) {
    return null;
  }
  // Only accept a short single question, so a rambling answer is ignored
  if (text.includes('?') && text.length <= 160) {
    const firstLine = text.split('\n')[0].trim();
    return firstLine.includes('?') ? firstLine : text;
  }
  return null;
}

// Runs a Python file with one command name and reports what it printed
function runWith(
  cmd: string,
  file: string
): Promise<{ output: string; missing: boolean; failed: boolean }> {
  return new Promise(resolve => {
    execFile(cmd, [file], { timeout: 20000 }, (error, stdout, stderr) => {
      if (error && (error as any).code === 'ENOENT') {
        resolve({ output: '', missing: true, failed: false });
        return;
      }
      let output = String(stdout) + String(stderr);
      if (error && (error as any).killed) {
        output += '\nThe program took too long and was stopped.';
      }
      resolve({ output: output.trim(), missing: false, failed: !!error });
    });
  });
}

// Saves the code to a temporary file and runs it
async function runPython(code: string): Promise<{ output: string; failed: boolean }> {
  const file = path.join(os.tmpdir(), 'aena-build-run.py');
  fs.writeFileSync(file, code);
  for (const cmd of ['python', 'py']) {
    const result = await runWith(cmd, file);
    if (!result.missing) {
      return {
        output: result.output || '(The program finished but printed nothing.)',
        failed: result.failed
      };
    }
  }
  return { output: 'Python is not installed on this computer.', failed: true };
}

// Builds a web page: writes the HTML, shows it in a tab, and opens it in the browser
async function buildWebPage(request: string): Promise<void> {
  const html = cleanCode(
    await thinking('Aena is building your page...', () => askAI(WEB_CODE_PROMPT, request)),
    'html'
  );
  const doc = await vscode.workspace.openTextDocument({ language: 'html', content: html });
  await vscode.window.showTextDocument(doc);

  const open = await vscode.window.showInformationMessage(
    'Your page is ready. Shall I open it in your browser?',
    { modal: true, detail: 'You can read the page code in the tab first.' },
    'Open it'
  );
  if (open !== 'Open it') {
    return;
  }

  const file = path.join(os.tmpdir(), 'aena-build-page.html');
  fs.writeFileSync(file, html);
  await vscode.env.openExternal(vscode.Uri.file(file));
  vscode.window.showInformationMessage(
    'Your page is open in your browser. To keep it, click the code tab and press Ctrl+S to save it as a file.'
  );
}

// Builds a Python program: writes it, asks permission, runs it, and explains the result
async function buildProgram(request: string): Promise<void> {
  const code = cleanCode(
    await thinking('Aena is writing the code...', () => askAI(CODE_PROMPT, request)),
    'python'
  );
  const doc = await vscode.workspace.openTextDocument({ language: 'python', content: code });
  await vscode.window.showTextDocument(doc);

  const run = await vscode.window.showInformationMessage(
    'The code is ready. Shall I run it?',
    {
      modal: true,
      detail: 'This runs the program on your computer. You can read the code in the tab first.'
    },
    'Run it'
  );
  if (run !== 'Run it') {
    return;
  }

  const result = await thinking('Aena is running the program...', () => runPython(code));

  // Our own code decides if it failed, so the small AI does not have to guess
  const explanation = await thinking('Aena is explaining the result...', () =>
    askAI(
      EXPLAIN_PROMPT,
      'They asked for: ' + request +
        '\n\nThe program ' + (result.failed ? 'had an error.' : 'ran without any errors.') +
        '\n\nThe program printed:\n' + result.output
    )
  );
  await vscode.window.showInformationMessage(
    'Here is what happened',
    { modal: true, detail: explanation + '\n\nWhat the program printed:\n' + result.output },
    'OK'
  );
}

export function activate(context: vscode.ExtensionContext) {
  const cmd = vscode.commands.registerCommand('aena-build.ask', async () => {
    const firstRequest = await vscode.window.showInputBox({
      prompt: 'What do you want to build? Say it in plain English.',
      placeHolder: 'e.g. Add up a list of prices and show the total'
    });
    if (!firstRequest) {
      return;
    }
    let request = firstRequest;

    try {
      // 1. If something important is missing, ask ONE short question
      const reply = await thinking('Aena is reading your request...', () =>
        askAI(CLARIFY_PROMPT, request)
      );
      const question = extractQuestion(reply);
      if (question) {
        const answer = await vscode.window.showInputBox({
          prompt: question,
          placeHolder: 'Type your answer, or press Enter to let Aena decide'
        });
        if (answer === undefined) {
          return; // the person pressed Escape
        }
        if (answer.trim()) {
          request = request + '. Extra detail: ' + answer.trim();
        }
      }

      // 2. Make a plain-English plan
      const website = isWebsiteRequest(request);
      const plan = await thinking('Aena is making a plan...', () =>
        askAI(
          PLAN_PROMPT,
          (website ? 'Build a single web page. ' : 'Build a small Python program. ') + request
        )
      );

      // 3. Ask the person before doing anything
      const go = await vscode.window.showInformationMessage(
        'Here is my plan. Shall I go ahead?',
        { modal: true, detail: plan },
        'Go ahead'
      );
      if (go !== 'Go ahead') {
        return;
      }

      // 4. Build it
      if (website) {
        await buildWebPage(request);
      } else {
        await buildProgram(request);
      }
    } catch (err) {
      vscode.window.showErrorMessage(
        'Aena could not reach the AI. Please open the Ollama app, then try again. ' +
          'You also need to have downloaded the model once (ollama pull ' + getModel() + ').'
      );
    }
  });
  context.subscriptions.push(cmd);
}

export function deactivate() {}