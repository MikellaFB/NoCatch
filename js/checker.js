// Страница анализа: ввод, файлы, запрос на сервер, показ результата
(() => {
  const MAX_TEXT = 25000;
  const MIN_TEXT = 30;
  const MAX_FILE_SIZE = 10 * 1024 * 1024;
  const MAX_FILES = 5;
  const TIMEOUT_MS = 90000;
  const EXTENSIONS = ["pdf", "docx", "txt", "rtf"];
  const LEVELS = { high: "Высокий риск", medium: "Средний риск", low: "Низкий риск" };

  const $ = id => document.getElementById(id);
  const input = $("contractInput");
  const roleSide = $("roleSide");
  const fileInput = $("fileInput");
  const dropZone = $("dropZone");
  const fileList = $("fileList");
  const notice = $("attachmentNotice");
  const checkBtn = $("checkBtn");
  const copyBtn = $("copyFixesBtn");
  const result = $("resultBox");

  let files = [];
  let fixesText = "";
  let currentRequest = null; // чтобы «Очистить» отменяла идущую проверку

  function setStatus(message, type = "") {
    $("statusText").textContent = message;
    $("statusText").className = `status ${type}`;
  }

  function escapeHtml(value) {
    const symbols = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return String(value ?? "").replace(/[&<>"']/g, char => symbols[char]);
  }

  function updateCounter() {
    const length = input.value.trim().length;
    const tooShort = length > 0 && length < MIN_TEXT;
    $("charCount").textContent = `${input.value.length.toLocaleString("ru-RU")} / ${MAX_TEXT.toLocaleString("ru-RU")}`;
    $("inputHint").textContent = tooShort ? `Добавь ещё символов: ${MIN_TEXT - length}`
      : length ? "Текст готов к проверке" : `Минимум ${MIN_TEXT} символов`;
    $("inputHint").classList.toggle("invalid", tooShort);
  }

  /* ---------- Файлы ---------- */
  function addFiles(list) {
    const rejected = [];
    let added = 0;

    for (const file of list) {
      const duplicate = files.some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified);
      if (duplicate) continue;

      if (!EXTENSIONS.includes(fileExtension(file))) rejected.push(`${file.name}: подходят только PDF, DOCX, TXT и RTF`);
      else if (!file.size) rejected.push(`${file.name}: пустой файл`);
      else if (file.size > MAX_FILE_SIZE) rejected.push(`${file.name}: больше 10 МБ`);
      else if (files.length >= MAX_FILES) rejected.push(`${file.name}: можно не больше ${MAX_FILES} файлов`);
      else { files.push(file); added++; }
    }

    renderFiles();
    notice.hidden = !rejected.length;
    notice.textContent = rejected.join(" · ");
    if (rejected.length) setStatus("Некоторые файлы не добавлены.", "error");
    else if (added) setStatus("Файлы добавлены.", "success");
  }

  function renderFiles() {
    fileList.replaceChildren(...files.map(file => {
      const size = file.size < 1024 * 1024
        ? `${Math.max(1, Math.round(file.size / 1024))} КБ`
        : `${(file.size / 1024 / 1024).toFixed(1)} МБ`;
      const item = document.createElement("li");
      item.className = "file";
      const type = document.createElement("span");
      type.className = "file-type";
      type.textContent = fileExtension(file).toUpperCase();
      const info = document.createElement("div");
      info.className = "file-info";
      info.innerHTML = `<strong>${escapeHtml(file.name)}</strong><span>${size}</span>`;
      const remove = document.createElement("button");
      remove.className = "remove";
      remove.type = "button";
      remove.setAttribute("aria-label", `Удалить ${file.name}`);
      remove.textContent = "×";
      item.append(type, info, remove);
      remove.addEventListener("click", () => {
        files = files.filter(f => f !== file);
        notice.hidden = true;
        setStatus("");
        renderFiles();
      });
      return item;
    }));
  }

  $("chooseFiles").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    addFiles(fileInput.files);
    fileInput.value = "";
  });

  // Если промахнуться мимо зоны, браузер не должен открывать файл вместо сайта
  const hasFiles = event => event.dataTransfer.types.includes("Files");
  window.addEventListener("dragover", event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dropZone.classList.toggle("drag", dropZone.contains(event.target));
  });
  window.addEventListener("drop", event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dropZone.classList.remove("drag");
    if (dropZone.contains(event.target)) addFiles(event.dataTransfer.files);
  });
  window.addEventListener("dragleave", event => {
    if (!event.relatedTarget) dropZone.classList.remove("drag");
  });

  /* ---------- Проверка ---------- */
  async function collectText() {
    const parts = [input.value.trim()];
    const selected = [...files];

    for (let i = 0; i < selected.length; i++) {
      const { name } = selected[i];
      setStatus(`Читаем файл ${i + 1} из ${selected.length}…`);
      let text;
      try {
        text = (await extractFileText(selected[i])).trim();
      } catch (error) {
        console.error(error);
        throw new Error(`Не удалось прочитать файл «${name}». ${/[а-яё]/i.test(error.message) ? error.message : "Возможно, он повреждён или защищён паролем."}`);
      }
      if (!text) throw new Error(`В файле «${name}» нет текста. Если это скан, вставь текст вручную.`);
      parts.push(`--- Файл: ${name} ---\n${text}`);
    }
    const combined = parts.filter(Boolean).join("\n\n");
    if (combined.length > MAX_TEXT) {
      throw new Error(`В документах получилось ${combined.length.toLocaleString("ru-RU")} символов. Максимум — ${MAX_TEXT.toLocaleString("ru-RU")}. Убери часть текста или раздели документы.`);
    }
    return combined;
  }

  function validate(text) {
    if (!text) return "Вставь текст договора или прикрепи документ.";
    if (text.length < MIN_TEXT) return `Текст слишком короткий. Минимум ${MIN_TEXT} символов.`;
    if (text.length > MAX_TEXT) return `Слишком длинный текст: ${text.length.toLocaleString("ru-RU")} символов из ${MAX_TEXT.toLocaleString("ru-RU")}. Проверь договор по частям.`;
    return "";
  }

  async function askServer(text, signal) {
    let response;
    try {
      response = await fetch(CONFIG.analyzeUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ text, role_side: roleSide.value }),
        signal
      });
    } catch (error) {
      if (error.name === "AbortError") throw error;
      throw new Error("Нет связи с сервером. Проверь интернет.");
    }
    if (!response.ok) throw new Error(`Сервер вернул ошибку ${response.status}.`);

    const data = await response.json().catch(error => {
      if (error.name === "AbortError") throw error;
      return null;
    });
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Сервер вернул непонятный ответ.");
    if (data.error) throw new Error(typeof data.error === "string" ? data.error : "Сервер не смог обработать запрос.");
    return data;
  }

  function showError(message) {
    result.innerHTML = `<div class="error-box">${escapeHtml(message)}</div>`;
  }

  function resetResult() {
    result.innerHTML = "";
    fixesText = "";
    copyBtn.hidden = true;
  }

  function renderResult(data) {
    if (data.is_contract === false) {
      showError(`Не похоже на договор. ${data.verdict || "Сервис проверяет договоры и оферты."}`);
      return;
    }

    const flags = (Array.isArray(data.red_flags) ? data.red_flags : []).filter(Boolean).slice(0, 30);
    const balanced = (Array.isArray(data.balanced_points) ? data.balanced_points : []).slice(0, 30);

    fixesText = flags.map(flag => String(flag.how_to_fix || "").trim()).filter(Boolean)
      .map((fix, i) => `${i + 1}. ${fix}`).join("\n");
    copyBtn.hidden = !fixesText;

    // Нет оценки — не показываем «0», иначе договор выглядит безопасным
    const raw = Number(data.risk_score ?? NaN);
    const score = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : null;
    const color = score >= 71 ? "var(--red)" : score >= 36 ? "var(--amber)" : "var(--green)";

    const balancedHtml = balanced.length
      ? `<section class="balanced"><strong>Что выглядит сбалансированно</strong><ul>${balanced.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul></section>`
      : "";

    const flagsHtml = flags.map(flag => {
      const level = Object.prototype.hasOwnProperty.call(LEVELS, flag.severity) ? flag.severity : "medium";
      return `<article class="flag ${level}">
        <span class="flag-level">${LEVELS[level]}</span>
        ${flag.clause_quote ? `<p class="quote">«${escapeHtml(flag.clause_quote)}»</p>` : ""}
        <p><strong>Проблема:</strong> ${escapeHtml(flag.risk_explanation || "описание не получено.")}</p>
        <p><strong>Как исправить:</strong> ${escapeHtml(flag.how_to_fix || "рекомендация не получена.")}</p>
      </article>`;
    }).join("");

    result.innerHTML = `<div class="result">
      <div class="result-heading">Результат проверки</div>
      <div class="score-row">
        <div><div class="score-label">Индекс риска</div><div class="score-num">${score === null ? "—" : `${score} / 100`}</div></div>
        <div class="verdict">${escapeHtml(data.verdict || "Результат проверки")}</div>
      </div>
      <div class="bar"><div class="bar-fill" style="width:${score ?? 0}%;background:${color}"></div></div>
      <p class="result-summary">${escapeHtml(data.summary || "")}</p>
      ${balancedHtml}
      ${flagsHtml || "<p>Явных красных флагов не найдено.</p>"}
    </div>`;
  }

  checkBtn.addEventListener("click", async () => {
    const request = new AbortController();
    currentRequest = request;
    checkBtn.disabled = true;
    resetResult();
    let timer;

    try {
      const text = await collectText();
      if (request.signal.aborted) return;

      const problem = validate(text);
      if (problem) {
        showError(problem);
        setStatus("Проверь текст и файлы.", "error");
        return;
      }

      setStatus("Анализируем документ…");
      timer = setTimeout(() => request.abort(), TIMEOUT_MS);
      const data = await askServer(text, request.signal);
      if (currentRequest !== request) return;
      renderResult(data);
      setStatus("Проверка завершена.", "success");
    } catch (error) {
      if (currentRequest !== request) return; // пользователь нажал «Очистить»
      showError(error.name === "AbortError" ? "Сервер отвечает слишком долго. Попробуй ещё раз." : error.message);
      setStatus("Проверка не выполнена.", "error");
    } finally {
      clearTimeout(timer);
      if (currentRequest === request) checkBtn.disabled = false;
    }
  });

  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(fixesText);
      setStatus("Правки скопированы.", "success");
    } catch {
      setStatus("Не удалось скопировать: браузер не дал доступ к буферу обмена.", "error");
    }
  });

  $("clearBtn").addEventListener("click", () => {
    currentRequest?.abort();
    currentRequest = null;
    checkBtn.disabled = false;
    input.value = "";
    roleSide.value = "auto";
    files = [];
    notice.hidden = true;
    renderFiles();
    updateCounter();
    resetResult();
    setStatus("Форма очищена.");
  });

  input.addEventListener("input", updateCounter);
  updateCounter();
})();
