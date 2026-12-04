# Tasapind

An Estonian stone worktop configurator with a five-surface showcase, material photographs, slab layouts, pricing and downloadable technical drawings. The site runs entirely in the browser.

[Open the showcase](https://gregor500.github.io/tasapind/)

## Project memory

Changes are saved in the current browser. To bring a project from the ChatGPT-hosted version, open **Töökoja vaade → Projekt → Salvesta** on the original site. On GitHub Pages, choose **Töökoja vaade → Projekt → Ava projekt** and select the downloaded JSON file. The file carries the project’s surfaces, material settings, custom photographs and prices. Each site keeps its own browser storage.

## Development and deployment

The application files are at the repository root. Serve this directory with a static HTTP server. Run the existing tests with `node --test *.test.cjs` on a current Node.js release.

GitHub Pages uses **GitHub Actions** as its publishing source. Each push to `main` runs the configurator tests, publishes the HTML, CSS, JavaScript and material assets, and checks the public files against the commit. The workflow can also be run manually from the Actions tab.

The migration source was Tasapind version 10, commit `421236b7960c2b44fbec41b31a3219626c833642`. Material photograph credits and price references are included with the catalogue.
