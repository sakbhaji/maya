import { defineConfig } from '@trigger.dev/sdk';

export default defineConfig({
  project: 'proj_znaedkisasrilkjdoktw',
  dirs: ['./trigger'],
  // Compute-time cap (pauses while waiting for client approvals)
  maxDuration: 300,
  retries: {
    enabledInDev: true,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1000,
      maxTimeoutInMs: 10000,
      factor: 2,
      randomize: true,
    },
  },
});
