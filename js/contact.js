// Отправка сообщений из формы на главной
(() => {
  const form = document.getElementById("contactForm");
  if (!form) return;

  const status = document.getElementById("formStatus");
  const button = form.querySelector('button[type="submit"]');
  const buttonText = button.textContent.trim();
  let sending = false;

  function setStatus(message, type = "") {
    status.textContent = message;
    status.className = `status ${type}`;
  }

  function setLoading(value) {
    sending = value;
    button.disabled = value;
    button.textContent = value ? "Отправляем…" : buttonText;
    form.setAttribute("aria-busy", String(value));
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (sending) return;

    const fields = new FormData(form);
    const name = String(fields.get("name") || "").trim();
    const contacts = String(fields.get("contact") || "").trim();
    const message = String(fields.get("message") || "").trim();
    const website = String(fields.get("companySite") || "").trim();

    if (!name || !contacts || !message) {
      setStatus("Заполни все поля формы.", "error");
      return;
    }
    if (name.length > 100 || contacts.length > 150 || message.length > 3000) {
      setStatus("Проверь длину введённых данных.", "error");
      return;
    }

    setLoading(true);
    setStatus("Отправляем обращение…");

    try {
      const response = await fetch(CONFIG.contactUrl, {
        method: "POST",
        // Apps Script принимает такой запрос без предварительного CORS-запроса.
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "feedback", name, contacts, message, website }),
        signal: AbortSignal.timeout(30000),
        redirect: "follow"
      });

      // Если пришла не JSON-страница, покажем своё сообщение, а не текст ошибки браузера
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || data.success !== true) {
        throw new Error(data && typeof data.error === "string" ? data.error : "Не удалось отправить обращение.");
      }

      form.reset();
      setStatus("Обращение отправлено. Спасибо!", "success");
    } catch (error) {
      console.error("Не удалось отправить форму:", error);
      setStatus(error.name === "TimeoutError"
        ? "Сервер долго не отвечает. Проверь, не появилось ли обращение в таблице, и попробуй позже."
        : (/[а-яё]/i.test(error.message) ? error.message : "Нет связи с сервером. Попробуй позже."), "error");
    } finally {
      setLoading(false);
    }
  });
})();
