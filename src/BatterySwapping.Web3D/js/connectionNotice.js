const ConnectionNotice = (() => {
  let currentCode = null;
  const $ = id => document.getElementById(id);

  function report(code, message = "") {
    const dialog = $("connection-dialog");
    if (!dialog) return;
    if (!code) {
      currentCode = null;
      if (dialog.open) dialog.close();
      return;
    }
    if (code === currentCode) return;
    currentCode = code;
    if (code === "duplicate") {
      const badge = $("connection");
      if (badge) {badge.textContent = "● TAB MÔ PHỎNG ĐÃ BỊ CHẶN"; badge.className = "status-pill offline";}
    }
    $("connection-title").textContent = code === "duplicate" || code === "lease"
      ? "Chỉ mở một tab mô phỏng" : "Mất kết nối hệ thống";
    $("connection-detail").textContent = message;
    if (!dialog.open) dialog.showModal();
  }

  async function init(start) {
    $("connection-reload").onclick = () => location.reload();
    $("connection-dismiss").onclick = () => $("connection-dialog").close();
    // A browser-owned lock survives asynchronous work and is released on reload/close.
    // The second tab must not acquire leases or connect with the same MQTT client ID.
    if (typeof navigator !== "undefined" && navigator.locks?.request) {
      return new Promise(resolve => {
        navigator.locks.request("bss-web3d-simulator", {ifAvailable:true}, async lock => {
          if (!lock) {
            report("duplicate", "Một tab mô phỏng khác đang hoạt động. Hãy đóng các tab mô phỏng còn lại, rồi tải lại trang này.");
            resolve(false);
            return;
          }
          try {
            await start();
            resolve(true);
            await new Promise(() => {});
          } catch (error) {
            report("backend", "Không thể khởi động mô phỏng. Kiểm tra backend, chỉ giữ một tab và tải lại trang. " + error.message);
            resolve(false);
          }
        }).catch(error => {
          report("backend", "Không thể kiểm tra tab mô phỏng. Hãy tải lại trang. " + error.message);
          resolve(false);
        });
      });
    }
    try { await start(); return true; }
    catch (error) { report("backend", "Không thể kết nối mô phỏng. Hãy kiểm tra backend và tải lại trang. " + error.message); return false; }
  }
  return {init, report};
})();
