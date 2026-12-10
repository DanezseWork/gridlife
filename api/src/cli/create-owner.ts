import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as readline from 'node:readline';
import { Writable } from 'node:stream';
import { provisionSingleOwner } from '../setup/setup.service';

function promptLine(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    let muted = false;
    const mutableStdout = new Writable({
      write(chunk: Buffer | string, encoding: BufferEncoding, callback) {
        if (!muted) {
          process.stdout.write(chunk, encoding);
        }
        callback();
      },
    });

    const rl = readline.createInterface({
      input: process.stdin,
      output: hidden && process.stdin.isTTY ? mutableStdout : process.stdout,
      terminal: Boolean(process.stdin.isTTY),
    });

    if (hidden && process.stdin.isTTY) {
      process.stdout.write(question);
      muted = true;
    }

    rl.question(hidden && process.stdin.isTTY ? '' : question, (answer) => {
      muted = false;
      if (hidden && process.stdin.isTTY) {
        process.stdout.write('\n');
      }
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const existingCount = await prisma.user.count();
    if (existingCount > 0) {
      console.error(
        'Refusing to create owner: an account already exists in gridlife.User.',
      );
      process.exitCode = 1;
      return;
    }

    const email = (await promptLine('Owner email: ')).trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      console.error('Error: Please enter a valid email address.');
      process.exitCode = 1;
      return;
    }

    const password = await promptLine('Owner password (min 8 chars): ', true);
    if (password.length < 8) {
      console.error('Error: Password must be at least 8 characters.');
      process.exitCode = 1;
      return;
    }

    const name = (await promptLine('Display name (optional): ')).trim() || null;

    const user = await provisionSingleOwner(prisma, {
      email,
      password,
      name,
    });

    console.log(
      `Created owner account "${user.email}". Sign in on the web app to complete onboarding.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(
    'Failed to create owner:',
    err instanceof Error ? err.message : err,
  );
  process.exit(1);
});
