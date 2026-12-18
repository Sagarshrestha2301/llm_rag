/* Prime the theme class before first paint to avoid a light flash in dark mode. */
(function () {
  try {
    var choice = localStorage.getItem("ragar-theme") || "system";
    var dark =
      choice === "dark" ||
      (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
  } catch (e) {}
})();
