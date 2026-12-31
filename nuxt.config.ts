// https://nuxt.com/docs/api/configuration/nuxt-config
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const packageJson = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf-8"),
);

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  // Server dependencies resolve Vue subpackage metadata; ship the complete Vue package.
  vue: { runtimeCompiler: true },
  nitro: {
    plugins: [
      fileURLToPath(
        new URL("./server/plugins/communications.ts", import.meta.url),
      ),
      fileURLToPath(new URL("./server/plugins/reminders.ts", import.meta.url)),
    ],
  },
  hooks: {
    "vite:extendConfig"(config) {
      // Nuxt 4.7 still supplies the legacy option; preserve its value using Vite 8.4's API.
      if (config.css?.devSourcemap !== undefined) {
        const css = config.css.devSourcemap;
        delete config.css.devSourcemap;
        const current = config.dev?.sourcemap;
        Object.assign(config, {
          dev: {
            ...config.dev,
            sourcemap: {
              ...(typeof current === "object"
                ? current
                : { js: current ?? true }),
              css,
            },
          },
        });
      }
    },
  },
  runtimeConfig: {
    vapidPrivateKey: "",
    vapidSubject: "",
    public: {
      appVersion: packageJson.version,
      vapidPublicKey: "",
    },
  },
  modules: [
    "@nuxt/eslint",
    "@nuxtjs/tailwindcss",
    "nuxt-lucide-icons",
    "@nuxt/image",
    "@vite-pwa/nuxt",
    "@pinia/nuxt",
    "shadcn-nuxt",
  ],
  css: ["~/assets/css/global.css"],
  tailwindcss: {
    viewer: true,
  },
  lucide: {
    namePrefix: "Icon",
  },
  pinia: {
    storesDirs: ["./stores/**"],
  },
  shadcn: {
    /**
     * Prefix for all the imported component.
     * @default "Ui"
     */
    prefix: "",
    /**
     * Directory that the component lives in.
     * Will respect the Nuxt aliases.
     * @link https://nuxt.com/docs/api/nuxt-config#alias
     * @default "@/components/ui"
     */
    componentDir: "@/components/ui",
  },
  app: {
    head: {
      title: "PetCare",
      meta: [
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        {
          name: "description",
          content:
            "PetCare - Votre compagnon de confiance pour les services de soins pour animaux.",
        },
      ],
      htmlAttrs: {
        lang: "fr",
      },
      link: [
        { rel: "icon", type: "image/png", href: "/favicon.png" },
        { rel: "manifest", href: "/manifest.webmanifest" },
      ],
    },
  },
  pwa: {
    integration: {
      configureCustomSWViteBuild(config) {
        // vite-plugin-pwa still adds the Rollup option internally. Keep a single SW bundle with Rolldown.
        const build = config.build;
        const rollup = build?.rollupOptions;
        if (!build || !rollup) return;
        const output = rollup.output;
        const outputs = Array.isArray(output) ? output : [output ?? {}];
        build.rolldownOptions = {
          ...rollup,
          output: outputs.map((options) => {
            const modern = { ...options, codeSplitting: false as const };
            delete modern.inlineDynamicImports;
            return modern;
          }),
        };
        delete build.rollupOptions;
      },
    },
    registerType: "autoUpdate",
    strategies: "injectManifest",
    srcDir: fileURLToPath(new URL("./app", import.meta.url)),
    filename: "sw.ts",
    injectManifest: {
      globPatterns: ["**/*.{js,css,html,png,ico,json}"],
    },
    devOptions: {
      enabled: true,
      type: "module",
    },
    manifest: {
      name: "PetCare",
      short_name: "PetCare",
      description:
        "Votre compagnon de confiance pour les services de soins pour animaux.",
      lang: "fr",
      start_url: "/",
      scope: "/",
      theme_color: "#ffffff",
      background_color: "#FFFFFF",
      display: "standalone",
      icons: [
        {
          src: "/pwa-192x192.png",
          sizes: "192x192",
          type: "image/png",
        },
        {
          src: "/pwa-512x512.png",
          sizes: "512x512",
          type: "image/png",
        },
      ],
    },
  },
});
