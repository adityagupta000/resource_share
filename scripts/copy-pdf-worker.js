const fs = require("fs");
const path = require("path");

const source = require.resolve("pdfjs-dist/build/pdf.worker.min.mjs");
const destination = path.join(process.cwd(), "public", "pdf.worker.min.mjs");

fs.copyFileSync(source, destination);
