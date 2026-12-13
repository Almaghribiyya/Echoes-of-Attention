import { defineConfig } from "astro/config";
export default defineConfig({
  srcDir: "./web/src",
  publicDir: "./web/public",
  output: "static",
  devToolbar: { enabled: false },
});
