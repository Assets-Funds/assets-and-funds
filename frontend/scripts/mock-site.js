// The only script of the static mock: the settings panel with its theme selector and the tabs of
// narrow screens.
(function () {
  var KEY = "mock-theme";

  function read() {
    try {
      return localStorage.getItem(KEY) || "light";
    } catch {
      return "light";
    }
  }

  function apply(choice) {
    var hour = new Date().getUTCHours();
    // same schedule as `isDarkAt`
    var dark =
      choice === "dark" || (choice === "auto" && (hour >= 20 || hour < 8));
    var root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark);
    root.style.colorScheme = dark ? "dark" : "light";
    document.querySelectorAll("[data-mock-theme]").forEach(function (button) {
      var pressed = button.getAttribute("data-mock-theme") === choice;
      button.setAttribute("aria-pressed", String(pressed));
    });
  }

  function showPanel(open) {
    var panel = document.getElementById("settings-panel");
    var button = document.querySelector("[data-mock-settings]");
    if (!panel || !button) return;
    ["visible", "scale-100", "opacity-100"].forEach(function (name) {
      panel.classList.toggle(name, open);
    });
    ["invisible", "scale-95", "opacity-0"].forEach(function (name) {
      panel.classList.toggle(name, !open);
    });
    button.setAttribute("aria-expanded", String(open));
  }

  document.addEventListener("change", function (event) {
    var tabs = event.target.closest("[data-mock-tabs]");
    if (tabs) location.assign(tabs.value);
  });

  apply(read()); // before the first paint
  document.addEventListener("DOMContentLoaded", function () {
    apply(read());
  });
  document.addEventListener("click", function (event) {
    var option = event.target.closest("[data-mock-theme]");
    if (option) {
      var choice = option.getAttribute("data-mock-theme");
      try {
        localStorage.setItem(KEY, choice);
      } catch {}
      apply(choice);
      return;
    }
    var button = event.target.closest("[data-mock-settings]");
    if (button) showPanel(button.getAttribute("aria-expanded") !== "true");
    else if (!event.target.closest("#settings-panel")) showPanel(false);
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") showPanel(false);
  });
})();
