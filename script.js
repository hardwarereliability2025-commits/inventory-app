/* ================= State ================= */
let stock = JSON.parse(localStorage.getItem("stock")) || [];
/*
  Stock item shape:
  { name, partNumber: string|null, uom, quantity: number, costInr: number|null }
*/
let transactions = JSON.parse(localStorage.getItem("transactions")) || [];
/*
  Transaction shape:
  { date, type: 'ADD'|'REMOVE', name, partNumber|null, qty, uom, costInr|null, by }
*/
let stockChart, monthlyChart;

const LS_USER = "inv_current_user";
const routes = ["dashboard","stock","add","remove","transactions"];

/* ================= Auth & Boot ================= */
window.addEventListener("load", () => {
  if (localStorage.getItem("isLoggedIn") === "true") {
    showAppShell();
    const initial = normalizeRoute(location.hash) || "dashboard";
    navigate(initial);
    const u = localStorage.getItem(LS_USER) || "";
    document.getElementById("userChip").textContent = u ? `Signed in: ${u}` : "";
  } else {
    showLogin();
  }

  // Events
  document.getElementById("loginBtn").addEventListener("click", login);
  document.getElementById("logoutBtn").addEventListener("click", logout);

  // Enter to submit only on login screen
  document.addEventListener("keydown", (e) => {
    const loginVisible = getComputedStyle(document.getElementById("loginPage")).display !== "none";
    if (loginVisible && e.key === "Enter") login();
  });

  // Password eye toggle
  const toggleBtn = document.getElementById('togglePwd');
  const pwdInput = document.getElementById('password');
  const eyeIcon = document.getElementById('eyeIcon');
  toggleBtn.addEventListener('click', ()=>{
    const showing = pwdInput.type === 'text';
    pwdInput.type = showing ? 'password' : 'text';
    eyeIcon.innerHTML = showing
      ? '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3.5"/>'
      : '<path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.77 21.77 0 0 1 5.06-5.94M9.88 9.88A3.5 3.5 0 0 1 12 8.5c1.93 0 3.5 1.57 3.5 3.5 0 .74-.24 1.43-.64 1.99M1 1l22 22"/>';
  });

  // Add/Remove handlers
  document.getElementById("addBtn").addEventListener("click", addStock);
  document.getElementById("removeBtn").addEventListener("click", removeStock);

  // Search bar (Overall Stock) → by item name or part number
  const searchEl = document.getElementById("stockSearch");
  if (searchEl) {
    const debounced = debounce(() => displayStock(searchEl.value), 110);
    searchEl.addEventListener("input", debounced);
  }

  // Export to Excel
  document.getElementById("exportBtn").addEventListener("click", exportStockToExcel);

  // Router: hashchange
  window.addEventListener("hashchange", () => {
    const r = normalizeRoute(location.hash) || "dashboard";
    if (localStorage.getItem("isLoggedIn") === "true") navigate(r);
  });
});

/* ================= Utilities ================= */
function debounce(fn, wait){ let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a),wait);} }
const norm = s => (s || "").toString().trim().toLowerCase();
const inr = n => new Intl.NumberFormat('en-IN', { style:'currency', currency:'INR', maximumFractionDigits:2 }).format(n||0);
function normalizeRoute(hash){ return (hash || "").replace(/^#/, "").toLowerCase(); }

function keyOf(item){
  // Key for matching stock entries (name + uom + partNumber)
  return `${norm(item.name)}|${norm(item.uom)}|${norm(item.partNumber||"")}`;
}

/* ================= Routing ================= */
function navigate(route){
  if (!routes.includes(route)) route = "dashboard";

  // Show only selected page
  routes.forEach(r => {
    const section = document.getElementById(`page-${r}`);
    if (section) section.style.display = (r === route) ? "block" : "none";
  });

  // Active menu link
  document.querySelectorAll(".nav-link").forEach(a => {
    const isActive = a.dataset.route === route;
    a.classList.toggle("active", isActive);
  });

  // Prefill "by" fields with logged-in user (still mandatory; user can overwrite)
  const user = localStorage.getItem(LS_USER) || "";
  if (route === "add" && !document.getElementById("addBy").value) {
    document.getElementById("addBy").value = user;
  }
  if (route === "remove" && !document.getElementById("removeBy").value) {
    document.getElementById("removeBy").value = user;
  }

  // Render page-specific data
  if (route === "dashboard") {
    updateDashboard();
    updateCharts();
  } else if (route === "stock") {
    const q = document.getElementById("stockSearch").value || "";
    displayStock(q);
  } else if (route === "transactions") {
    displayTransactions();
  }

  if (location.hash.replace("#","") !== route) location.hash = route;
}

/* ================= Auth ================= */
function showLogin(){
  document.getElementById("loginPage").style.display = "grid";
  document.getElementById("appShell").style.display = "none";
}
function showAppShell(){
  document.getElementById("loginPage").style.display = "none";
  document.getElementById("appShell").style.display = "block";
}

function login(){
  const user = document.getElementById('username').value.trim();
  const pass = document.getElementById('password').value;

  // NOTE: Front-end only auth (for demo/local use).
  if (user === "Reliability" && pass === "Hwr@2026#") {
    localStorage.setItem("isLoggedIn","true");
    localStorage.setItem(LS_USER, user);
    document.getElementById("userChip").textContent = `Signed in: ${user}`;
    showAppShell();
    navigate("dashboard");
    document.getElementById('errorMsg').innerText = '';
  } else {
    document.getElementById('errorMsg').innerText = "Invalid Username or Password!";
  }
}

function logout(){
  localStorage.removeItem("isLoggedIn");
  document.getElementById("userChip").textContent = "";
  showLogin();
}

/* ================= Persistence ================= */
function saveData(){
  localStorage.setItem("stock", JSON.stringify(stock));
  localStorage.setItem("transactions", JSON.stringify(transactions));
}

/* ================= Inventory Ops ================= */
// Mandatory validator (Cost & Part Number are optional; "by" is mandatory now)
function validateRequired(fields){
  for (const f of fields){
    if (f.value === undefined) return `${f.label} is required`;
    if (typeof f.value === "string" && f.value.trim() === "") return `${f.label} is required`;
    if (typeof f.value === "number" && (!Number.isFinite(f.value) || f.value <= 0)) return `${f.label} must be a positive number`;
  }
  return "";
}

function findStockItem(name, uom, partNumber){
  const key = keyOf({name, uom, partNumber});
  return stock.find(s => keyOf(s) === key);
}

function addStock(){
  const name = document.getElementById("addName").value.trim();
  const part = document.getElementById("addPart").value.trim(); // optional
  const qty  = Number(document.getElementById("addQty").value);
  const uom  = document.getElementById("addUom").value.trim();
  const costStr = document.getElementById("addCost").value.trim(); // optional
  const by   = document.getElementById("addBy").value.trim(); // MANDATORY

  const err = validateRequired([
    { label:"Item Name", value:name },
    { label:"Qty", value:qty },
    { label:"UOM", value:uom },
    { label:"Added by", value:by }
  ]);
  if (err){ alert(err); return; }

  const costNum = costStr === "" ? null : Number(costStr);
  if (costStr !== "" && (!Number.isFinite(costNum) || costNum < 0)){
    alert("Cost (INR) must be a non-negative number"); return;
  }

  // Update or insert stock entry (match by name+uom+part)
  let item = findStockItem(name, uom, part || null);
  if (item){
    item.quantity += qty;
    if (costNum !== null) item.costInr = costNum; // update cost if provided
  } else {
    item = { name, partNumber: part || null, uom, quantity: qty, costInr: costNum };
    stock.push(item);
  }

  // Record transaction
  transactions.push({
    date: new Date().toLocaleString(),
    type: "ADD",
    name,
    partNumber: part || null,
    qty,
    uom,
    costInr: costNum,
    by
  });

  saveData();

  // Clear form
  ["addName","addPart","addQty","addUom","addCost","addBy"].forEach(id => document.getElementById(id).value = "");

  // Refresh views
  updateDashboard();
  if (location.hash === "#stock") displayStock(document.getElementById("stockSearch").value);
  if (location.hash === "#transactions") displayTransactions();
  updateCharts();
}

function removeStock(){
  const name = document.getElementById("removeName").value.trim();
  const part = document.getElementById("removePart").value.trim(); // optional
  const qty  = Number(document.getElementById("removeQty").value);
  const uom  = document.getElementById("removeUom").value.trim();
  const costStr = document.getElementById("removeCost").value.trim(); // optional
  const by   = document.getElementById("removeBy").value.trim(); // MANDATORY

  const err = validateRequired([
    { label:"Item Name", value:name },
    { label:"Qty", value:qty },
    { label:"UOM", value:uom },
    { label:"Removed by", value:by }
  ]);
  if (err){ alert(err); return; }

  let item = findStockItem(name, uom, part || null);
  if (!item){ 
    // If not found and part was provided, try fallback without part
    if (part) item = findStockItem(name, uom, null);
  }
  if (!item){ alert("Item not found in stock."); return; }
  if (item.quantity < qty){ alert("Insufficient stock."); return; }

  const costNum = costStr === "" ? null : Number(costStr);
  if (costStr !== "" && (!Number.isFinite(costNum) || costNum < 0)){
    alert("Cost (INR) must be a non-negative number"); return;
  }

  item.quantity -= qty;

  // Record transaction
  transactions.push({
    date: new Date().toLocaleString(),
    type: "REMOVE",
    name,
    partNumber: part || item.partNumber || null,
    qty,
    uom,
    costInr: costNum,
    by
  });

  saveData();

  // Clear form
  ["removeName","removePart","removeQty","removeUom","removeCost","removeBy"].forEach(id => document.getElementById(id).value = "");

  // Refresh views
  updateDashboard();
  if (location.hash === "#stock") displayStock(document.getElementById("stockSearch").value);
  if (location.hash === "#transactions") displayTransactions();
  updateCharts();
}

/* ================= Export to Excel ================= */
function exportStockToExcel(){
  if (!window.XLSX) {
    alert("Export library not loaded. Check your internet connection.");
    return;
  }

  // Build rows from full current stock (not just filtered)
  const rows = stock.map(i => {
    const status = i.quantity === 0 ? "Out of Stock" : (i.quantity < 5 ? "Low Stock" : "Available");
    const totalCost = (Number.isFinite(i.costInr) ? i.costInr : 0) * (i.quantity || 0);
    return {
      "Item": i.name,
      "Part Number": i.partNumber || "",
      "UOM": i.uom,
      "Quantity": i.quantity,
      "Cost (INR)": Number.isFinite(i.costInr) ? i.costInr : "",
      "Total Cost (INR)": totalCost || "",
      "Status": status
    };
  });

  // Add a Grand Total row
  const grandTotal = stock.reduce((sum, i) => {
    const cost = Number.isFinite(i.costInr) ? i.costInr : 0;
    return sum + (i.quantity || 0) * cost;
  }, 0);

  rows.push({
    "Item": "Grand Total",
    "Part Number": "",
    "UOM": "",
    "Quantity": "",
    "Cost (INR)": "",
    "Total Cost (INR)": grandTotal,
    "Status": ""
  });

  const header = ["Item","Part Number","UOM","Quantity","Cost (INR)","Total Cost (INR)","Status"];
  const ws = XLSX.utils.json_to_sheet(rows, { header });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Overall Stock");

  // Optional: set basic column widths
  ws['!cols'] = [
    { wch: 28 }, // Item
    { wch: 18 }, // Part Number
    { wch: 10 }, // UOM
    { wch: 10 }, // Qty
    { wch: 14 }, // Cost
    { wch: 18 }, // Total Cost
    { wch: 14 }  // Status
  ];

  const fname = `overall_stock_${new Date().toISOString().slice(0,10)}.xlsx`;
  XLSX.writeFile(wb, fname);
}

/* ================= Renderers ================= */
function displayStock(query = ""){
  const tbody = document.getElementById("stockTable");
  tbody.innerHTML = "";

  const q = norm(query);
  const items = q
    ? stock.filter(i => norm(i.name).includes(q) || norm(i.partNumber).includes(q))
    : stock.slice();

  items.forEach(item => {
    let status = "Available";
    let rowClass = "";
    if (item.quantity === 0) { status = "Out of Stock"; rowClass = "out-stock"; }
    else if (item.quantity < 5) { status = "Low Stock"; rowClass = "low-stock"; }

    const tr = document.createElement("tr");
    tr.className = rowClass;
    tr.innerHTML = `
      <td>${item.name}</td>
      <td>${item.partNumber ?? ""}</td>
      <td>${item.uom}</td>
      <td>${item.quantity}</td>
      <td>${item.costInr != null ? inr(item.costInr) : ""}</td>
      <td>${status}</td>
    `;
    tbody.appendChild(tr);
  });
}

function displayTransactions(){
  const tbody = document.getElementById("transactionTable");
  tbody.innerHTML = "";
  transactions.slice().reverse().forEach(t => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${t.date}</td>
      <td>${t.type}</td>
      <td>${t.name}</td>
      <td>${t.partNumber ?? ""}</td>
      <td>${t.qty}</td>
      <td>${t.uom}</td>
      <td>${t.costInr != null ? inr(t.costInr) : ""}</td>
      <td>${t.by || ""}</td>
    `;
    tbody.appendChild(tr);
  });
}

function updateDashboard(){
  // KPIs
  document.getElementById("totalItems").innerText = stock.length;
  document.getElementById("totalQuantity").innerText =
    stock.reduce((sum, i) => sum + (i.quantity||0), 0);

  // NEW: Total Cost from overall stock
  const totalCost = stock.reduce((sum, i) => {
    const cost = Number.isFinite(i.costInr) ? i.costInr : 0;
    return sum + (i.quantity || 0) * cost;
  }, 0);
  document.getElementById("totalCost").innerText = inr(totalCost);
}

function updateCharts(){
  // Stock bar
  if (stockChart) stockChart.destroy();
  const sc = document.getElementById("stockChart").getContext("2d");
  stockChart = new Chart(sc, {
    type: "bar",
    data: {
      labels: stock.map(i => i.name + (i.partNumber ? ` (${i.partNumber})` : "")),
      datasets: [{
        label: "Stock Quantity",
        data: stock.map(i => i.quantity),
        backgroundColor: "#007bff"
      }]
    }
  });

  // Monthly consumption line (REMOVEs)
  let monthlyData = {};
  transactions.forEach(t => {
    if (t.type === "REMOVE") {
      const m = new Date(t.date).toLocaleString('default', { month: 'short', year: 'numeric' });
      monthlyData[m] = (monthlyData[m] || 0) + t.qty;
    }
  });

  if (monthlyChart) monthlyChart.destroy();
  const mc = document.getElementById("monthlyChart").getContext("2d");
  monthlyChart = new Chart(mc, {
    type: "line",
    data: {
      labels: Object.keys(monthlyData),
      datasets: [{
        label: "Monthly Consumption",
        data: Object.values(monthlyData),
        borderColor: "red",
        backgroundColor: "rgba(255,0,0,0.08)",
        fill: true,
        tension: 0.2
      }]
    }
  });
}