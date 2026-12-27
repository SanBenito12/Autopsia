import * as readline from 'readline';

/** ¿Hay una persona delante que pueda contestar? */
export const isInteractive = (): boolean => process.stdin.isTTY === true && process.stdout.isTTY === true && !process.env.CI;

/** Pregunta de sí o no. Intro acepta; cerrar la entrada (Ctrl+D) cuenta como un no. */
export function confirm(question: string): Promise<boolean> {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    prompt.on('close', () => resolve(false));
    prompt.question(question, (answer) => {
      resolve(/^\s*(|y|yes|s|si|sí)\s*$/i.test(answer));
      prompt.close();
    });
  });
}
