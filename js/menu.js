// Мобильное меню
(() => {
  const button = document.querySelector(".menu-toggle");
  const links = document.querySelector(".nav-links");

  function setMenu(open) {
    links.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(open));
    button.textContent = open ? "×" : "☰";
  }

  button.addEventListener("click", () => setMenu(!links.classList.contains("open")));
  links.addEventListener("click", event => {
    if (event.target.closest("a")) setMenu(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") setMenu(false);
  });
})();
