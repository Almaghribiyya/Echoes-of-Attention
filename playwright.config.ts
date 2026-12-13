import { defineConfig } from "@playwright/test";
const binary = process.env.EOA_CHROMIUM;
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 45000,
  use: { baseURL: "http://127.0.0.1:4391", reducedMotion: "reduce" },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4391",
    url: "http://127.0.0.1:4391",
    reuseExistingServer: false,
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        launchOptions: binary
          ? { executablePath: binary, args: ["--no-proxy-server"] }
          : {},
      },
    },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
