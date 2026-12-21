(() => {
    "use strict";

    const terminal = document.querySelector("[data-market-terminal]");
    if (!terminal) return;

    const refreshButton = terminal.querySelector("[data-market-refresh]");
    const status = terminal.querySelector("[data-market-status]");
    const symbols = ["BTC", "ETH", "DOGE"];
    const refreshInterval = 60_000;
    const minimumManualGap = 10_000;
    const endpoint = "https://api.coinbase.com/v2/prices/";
    const quotes = symbols.map((symbol) => {
        const card = terminal.querySelector(`[data-coin="${symbol}"]`);
        return {
            symbol,
            price: card.querySelector("[data-price]"),
            state: card.querySelector("[data-quote-state]"),
            receivedAt: null
        };
    });

    let busy = false;
    let lastAttempt = 0;
    let unlockTimer;

    const clock = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZoneName: "short"
    });

    function formatPrice(symbol, value) {
        return new Intl.NumberFormat("en-GB", {
            style: "currency",
            currency: "GBP",
            minimumFractionDigits: symbol === "DOGE" ? 4 : 2,
            maximumFractionDigits: symbol === "DOGE" ? 6 : 2
        }).format(value);
    }

    async function getPrice(symbol, signal) {
        const response = await fetch(`${endpoint}${symbol}-GBP/spot`, {
            signal,
            credentials: "omit",
            cache: "no-store",
            referrerPolicy: "no-referrer"
        });
        if (!response.ok) throw new Error("Quote request failed");

        const { data } = await response.json();
        const value = Number(data?.amount);
        if (data?.base !== symbol || data?.currency !== "GBP" ||
            !Number.isFinite(value) || value <= 0) {
            throw new Error("Invalid GBP quote");
        }
        return value;
    }

    async function refresh() {
        if (busy || document.hidden) return;
        const now = Date.now();
        if (lastAttempt && now - lastAttempt < minimumManualGap) return;

        busy = true;
        lastAttempt = now;
        refreshButton.disabled = true;
        status.textContent = "Checking prices…";
        clearTimeout(unlockTimer);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8_000);
        try {
            const results = await Promise.allSettled(
                quotes.map(({ symbol }) => getPrice(symbol, controller.signal))
            );
            const fetchedAt = new Date();
            let updated = 0;

            results.forEach((result, index) => {
                const quote = quotes[index];
                if (result.status === "fulfilled") {
                    quote.price.textContent = formatPrice(quote.symbol, result.value);
                    quote.receivedAt = fetchedAt;
                    quote.state.textContent = "";
                    updated += 1;
                } else {
                    quote.state.textContent = quote.receivedAt
                        ? `Last fetched ${clock.format(quote.receivedAt)}`
                        : "Unavailable";
                }
            });

            if (updated === quotes.length) {
                status.textContent = `Fetched at ${clock.format(fetchedAt)}.`;
            } else if (updated) {
                status.textContent = `${updated} of 3 prices refreshed at ${clock.format(fetchedAt)}.`;
            } else {
                status.textContent = "Price feed unavailable. Try again shortly.";
            }
        } finally {
            clearTimeout(timeout);
            busy = false;
            unlockTimer = setTimeout(() => {
                refreshButton.disabled = false;
            }, Math.max(0, minimumManualGap - (Date.now() - lastAttempt)));
        }
    }

    refreshButton.hidden = false;
    refreshButton.addEventListener("click", refresh);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && Date.now() - lastAttempt >= refreshInterval) refresh();
    });
    setInterval(refresh, refreshInterval);
    refresh();
})();
