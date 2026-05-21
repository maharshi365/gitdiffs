chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "fetchPatch" || typeof message.url !== "string") {
    return false;
  }

  fetch(message.url, {
    credentials: "include",
    headers: {
      Accept: "text/x-patch,text/plain;q=0.9,*/*;q=0.8",
    },
  })
    .then(async (response) => {
      const text = await response.text();
      sendResponse({
        ok: response.ok,
        status: response.status,
        text,
        url: response.url,
      });
    })
    .catch((error) => {
      sendResponse({
        ok: false,
        status: 0,
        error: error instanceof Error ? error.message : "Unknown fetch error",
      });
    });

  return true;
});
