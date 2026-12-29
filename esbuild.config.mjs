import esbuild from "esbuild";
import process from "process";
import builtins from "builtin-modules";
import fs from "fs";

const production = process.argv[2] === "production";

const stylesPlugin = {
  name: "work-table-styles",
  setup(build) {
    build.onEnd(() => {
      const fonts = fs.existsSync("fonts.css") ? fs.readFileSync("fonts.css", "utf8") : "";
      const css = fs.existsSync("src/styles.css") ? fs.readFileSync("src/styles.css", "utf8") : "";
      let art = "/* Artwork exported from the Open Pencil design file */\n";
      let artVars = "";
      const artDir = "assets";
      if (fs.existsSync(artDir)) {
        for (const file of fs.readdirSync(artDir)) {
          const mime = { ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" }[
            file.slice(file.lastIndexOf(".")).toLowerCase()
          ];
          if (!mime) continue;
          const name = file.replace(/\.[^.]+$/, "");
          const data = fs.readFileSync(`${artDir}/${file}`).toString("base64");
          artVars += `  --wt-asset-${name}: url("data:${mime};base64,${data}");\n`;
          art += `.wt-art-${name} { background-image: var(--wt-asset-${name}); }\n`;
        }
      }
      art = `:root {\n${artVars}}\n` + art;
      fs.writeFileSync("styles.css", fonts + "\n" + art + "\n" + css);
    });
  },
};

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...builtins,
  ],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
  minify: production,
  plugins: [stylesPlugin],
});

if (production) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
