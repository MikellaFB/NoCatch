// Чтение поддерживаемых форматов прямо в браузере
const LIBS = {
  pdf: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs",
  pdfWorker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs",
  docx: "https://cdn.jsdelivr.net/npm/mammoth@1.13.1/mammoth.browser.min.js"
};

let pdfModulePromise;

function fileExtension(file) {
  return file.name.split(".").pop().toLowerCase();
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.crossOrigin = "anonymous";
    script.referrerPolicy = "no-referrer";
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error("Не удалось загрузить модуль чтения DOCX. Проверь интернет."));
    };
    document.head.appendChild(script);
  });
}

async function getPdfModule() {
  // Модуль загружается один раз, даже если пользователь добавил несколько PDF.
  if (!pdfModulePromise) {
    pdfModulePromise = import(LIBS.pdf).catch(error => {
      pdfModulePromise = null;
      throw error;
    });
  }
  const pdfjs = await pdfModulePromise;
  pdfjs.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
  return pdfjs;
}

function decodeText(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1251").decode(bytes);
  }
}

function stripRtf(rtf) {
  const codePage = /\\fcharset204/.test(rtf) ? "1251" : (rtf.match(/\\ansicpg(\d+)/) || [])[1] || "1251";
  const decoder = new TextDecoder(`windows-${codePage}`);
  const skipGroups = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "listtable", "listoverridetable"]);
  const words = { par: "\n", line: "\n", row: "\n", sect: "\n", tab: "\t", cell: "\t", emdash: "—", endash: "–", lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”", bullet: "•" };
  const token = /\\'([0-9a-fA-F]{2})|\\([a-zA-Z]+)(-?\d+)? ?|\\([\s\S])|([{}])|[\r\n]+|([^\\{}\r\n]+)/g;
  const stack = [];
  let state = { skip: false, uc: 1 };
  let fallback = 0;
  let out = "";
  let match;

  while ((match = token.exec(rtf))) {
    const [, hex, word, number, symbol, brace, text] = match;
    if (brace === "{") {
      stack.push({ ...state });
    } else if (brace === "}") {
      state = stack.pop() || state;
      fallback = 0;
    } else if (word) {
      if (skipGroups.has(word)) state.skip = true;
      else if (word === "uc") state.uc = Number(number);
      else if (word === "u") {
        if (!state.skip) out += String.fromCharCode((Number(number) + 65536) % 65536);
        fallback = state.uc;
      } else if (!state.skip && words[word]) out += words[word];
    } else if (hex) {
      if (fallback) fallback--;
      else if (!state.skip) out += decoder.decode(new Uint8Array([parseInt(hex, 16)]));
    } else if (symbol) {
      if (symbol === "*") state.skip = true;
      else if (!state.skip && "\\{}".includes(symbol)) out += symbol;
      else if (!state.skip && symbol === "~") out += " ";
      else if (!state.skip && /[\r\n]/.test(symbol)) out += "\n"; // так абзацы пишет TextEdit на Mac
    } else if (text) {
      const rest = text.slice(fallback);
      fallback = Math.max(0, fallback - text.length);
      if (!state.skip) out += rest;
    }
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

async function checkFileSignature(file, ext) {
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const starts = (...values) => values.every((value, index) => bytes[index] === value);

  if (ext === "pdf" && !starts(0x25, 0x50, 0x44, 0x46, 0x2d)) {
    throw new Error("Файл не похож на PDF.");
  }
  if (ext === "docx" && !starts(0x50, 0x4b, 0x03, 0x04) && !starts(0x50, 0x4b, 0x05, 0x06)) {
    throw new Error("Файл не похож на DOCX.");
  }
  if (ext === "rtf" && !starts(0x7b, 0x5c, 0x72, 0x74, 0x66)) {
    throw new Error("Файл не похож на RTF.");
  }
}

async function extractPdf(file) {
  const pdfjs = await getPdfModule();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 200) throw new Error("В PDF больше 200 страниц. Раздели документ на несколько частей.");
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const content = await (await pdf.getPage(number)).getTextContent();
      pages.push(content.items.map(item => (item.str || "") + (item.hasEOL ? "\n" : "")).join(""));
    }
    return pages.join("\n\n");
  } finally {
    await task.destroy(); // освобождаем память, даже если была ошибка
  }
}

async function extractDocx(file) {
  if (!window.mammoth) await loadScript(LIBS.docx);
  const result = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return result.value;
}

async function extractFileText(file) {
  const ext = fileExtension(file);
  await checkFileSignature(file, ext);
  if (ext === "pdf") return extractPdf(file);
  if (ext === "docx") return extractDocx(file);
  const text = decodeText(await file.arrayBuffer());
  return ext === "rtf" ? stripRtf(text) : text;
}
