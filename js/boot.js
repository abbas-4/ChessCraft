// Runs before first paint so the panel never flashes the full-page layout.
if (new URLSearchParams(location.search).has("panel")) document.documentElement.classList.add("embed");
