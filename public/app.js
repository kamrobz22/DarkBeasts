const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const modal = document.getElementById("modal");
const title = document.getElementById("modal-title");
const copy = document.getElementById("modal-copy");
const close = () => { modal.classList.remove("open"); modal.setAttribute("aria-hidden", "true"); };
function showModal(heading, message) {
  title.textContent = heading;
  copy.textContent = message;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
}
document.getElementById("close-modal").addEventListener("click", close);
document.getElementById("modal-ok").addEventListener("click", close);
modal.addEventListener("click", event => { if (event.target === modal) close(); });

document.querySelectorAll("[data-beast]").forEach(button => {
  button.addEventListener("click", () => {
    const name = button.dataset.beast;
    showModal(name, "This creature's 3D model, live animation, details and verified ownership options will be added in the next build.");
  });
});
document.querySelectorAll("[data-action]").forEach(button => {
  button.addEventListener("click", () => {
    const action = button.dataset.action;
    const message = action === "deposit"
      ? "Deposits are not enabled in this preview. Payment addresses and confirmation logic will only be activated after secure payment verification is configured."
      : action === "withdraw"
      ? "Withdrawals are not enabled in this preview. The final flow will show eligibility, fees, network and transaction status before confirmation."
      : "Your Telegram-linked wallet and transaction history will appear here once account storage is configured.";
    showModal(action.toUpperCase(), message);
  });
});

fetch("/api/config").then(r => r.json()).then(config => {
  document.documentElement.dataset.app = config.appName;
}).catch(() => {});
