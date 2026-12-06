import * as vscode from 'vscode';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { execFile } from 'child_process';
const FENCE = '`'.repeat(3);
const MODEL = 'qwen2.5-coder:1.5b';

const PLAN_PROMPT =
  'You help people with no technical background. In 2 to 4 short, simple sentences, ' +
  'explain what you will build for their request. No jargon and no code.';



const EXPLAIN_PROMPT =
  'You explain results to a non-technical person in 2 to 3 simple sentences. No jargon. ' +
  'You are told whether the program had an error. If it ran without errors, the program worked: ' +
  'say what it did and repeat the result. Only say something went wrong if you are told there was an error. ' +
  'Never tell the person to change the code.';

const CODE_PROMPT =
  'Write one complete, simple Python 3 program for the request, using only the standard library. ' +
  'Rules: ' +
  '(1) Use clear variable names and correct spelling. Money is a "price", never a "prize"; call the final amount total_price. ' +
  '(2) If the request has no data, make up a small realistic sample at the top: a dictionary that maps each item name to its own different price. ' +
  '(3) Loop over the data, print each item, then print the final result clearly. ' +
  '(4) Do not copy these rules into comments. ' +
  '(5) Put the whole program inside one block that starts with a line of ' + FENCE + 'python and ends with a line of ' + FENCE + '. ' +
  'Write nothing outside that block.';

// Sends a message to the AI running on your computer (Ollama) and returns its answer
async function askAI(system: string, user: string): Promise<string> {
  const res = await (globalThis as any).fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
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

// Takes only the program from the AI's answer and drops any extra talking
function cleanCode(text: string): string {
  const fenced = text.match(new RegExp(FENCE + '[a-zA-Z]*\\n([\\s\\S]*?)' + FENCE));
  if (fenced) {
    return fenced[1].trim();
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

export function activate(context: vscode.ExtensionContext) {
  const cmd = vscode.commands.registerCommand('aena-build.ask', async () => {
    const request = await vscode.window.showInputBox({
      prompt: 'What do you want to build? Say it in plain English.',
      placeHolder: 'e.g. Add up a list of prices and show the total'
    });
    if (!request) {
      return;
    }

    try {
      // 1. Make a plain-English plan
      const plan = await thinking('Aena is making a plan...', () =>
        askAI(PLAN_PROMPT, request)
      );

      // 2. Ask the person before doing anything
      const go = await vscode.window.showInformationMessage(
        'Here is my plan. Shall I go ahead?',
        { modal: true, detail: plan },
        'Go ahead'
      );
      if (go !== 'Go ahead') {
        return;
      }

      // 3. Write the code in a new tab
      const code = cleanCode(
        await thinking('Aena is writing the code...', () => askAI(CODE_PROMPT, request))
      );
      const doc = await vscode.workspace.openTextDocument({ language: 'python', content: code });
      await vscode.window.showTextDocument(doc);

      // 4. Ask again before running anything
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

      // 5. Run it
      const result = await thinking('Aena is running the program...', () => runPython(code));

      // 6. Explain the result in plain English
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
    } catch (err) {
      vscode.window.showErrorMessage(
        'Aena could not reach the AI. Is Ollama running? ' + String(err)
      );
    }
  });
  context.subscriptions.push(cmd);
}

export function deactivate() {}