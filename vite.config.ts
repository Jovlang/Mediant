import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode, isSsrBuild }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    base: "./",
    publicDir: isSsrBuild ? false : "public",
    server: {
      allowedHosts: env.VITE_ALLOWED_HOST ? [env.VITE_ALLOWED_HOST] : [],
    },
    test: {
      setupFiles: ["src/test/setup.ts"],
    },
  };
});
