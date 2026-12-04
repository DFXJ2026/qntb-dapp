/* QNTB DApp · 前端交互层 */
(function () {
  const CFG = window.QNTB_CONFIG || { chainId: 97, deployed: false, contracts: {} };
  const ABI = window.QNTB_ABI || {};
  const ZERO = "0x0000000000000000000000000000000000000000";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  const state = {
    live: !!(CFG.deployed && CFG.contracts && CFG.contracts.QNTBToken),
    // 有 DEX 交易对才开放买卖；主网「实体电商版」无交易对，买卖置灰
    swap: !!(CFG.deployed && CFG.contracts && CFG.contracts.MockPair && CFG.contracts.MockPair !== ZERO),
    faucet: !!(CFG.deployed && CFG.faucet === true),
    read: null,
    provider: null,
    signer: null,
    account: null,
    contract: {},
    readContract: {},
    price: 1e13, // 1e18 精度
    changeBps: 0,
    maxSupply: 0n,
    supply: 0n,
    burned: 0n,
    treasury: 0n,
    nodes: [],
    products: [],
    tab: "normal",
    myNode: 0,
  };

  /* ---------------- 工具 ---------------- */
  const fmtNum = (v, d = 2) =>
    Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmtToken = (v) =>
    Number(v).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "--");
  const priceText = (p) => "$" + Number(p).toFixed(8);

  function toast(title, msg, type) {
    const el = document.createElement("div");
    el.className = "toast " + (type || "");
    el.innerHTML = `<b>${title}</b>${msg}`;
    $("#toastWrap").appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = ".3s";
      setTimeout(() => el.remove(), 320);
    }, 4200);
  }

  let modalResolve = null;
  function confirmModal(title, body) {
    $("#modalTitle").textContent = title;
    $("#modalBody").textContent = body;
    $("#modal").classList.add("show");
    return new Promise((res) => (modalResolve = res));
  }
  $("#modalCancel").onclick = () => {
    $("#modal").classList.remove("show");
    modalResolve && modalResolve(false);
  };
  $("#modalOk").onclick = () => {
    $("#modal").classList.remove("show");
    modalResolve && modalResolve(true);
  };

  const setText = (sel, v) => {
    const el = $(sel);
    if (el) el.textContent = v;
  };

  /* ---------------- 导航 ---------------- */
  const TITLES = {
    dashboard: "资产总览",
    buy: "买入 / 卖出",
    node: "节点认购",
    mall: "商城挖矿",
    card: "VISA 卡",
    team: "推广团队",
    doc: "经济白皮书",
  };
  function go(view) {
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
    $$(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.view === view));
    setText("#pageTitle", TITLES[view] || "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  $$(".nav-item").forEach((n) => (n.onclick = () => go(n.dataset.view)));
  $$("[data-jump]").forEach((b) => (b.onclick = () => go(b.dataset.jump)));

  /* ---------------- 演示数据 ---------------- */
  const DEMO = {
    price: 1e13,
    changeBps: 234,
    supply: 10_000_000_000,
    burned: 1_284_600_000,
    treasury: 486_320,
    nodes: [
      { name: "普通节点", price: 100, sold: 12840, cap: 50000, weight: 15 },
      { name: "进阶节点", price: 300, sold: 5210, cap: 20000, weight: 15 },
      { name: "高级节点", price: 500, sold: 1460, cap: 5000, weight: 20 },
      { name: "全球节点", price: 1000, sold: 720, cap: 2000, weight: 20 },
      { name: "超级节点", price: 3000, sold: 186, cap: 500, weight: 30 },
    ],
    products: [
      { name: "QNTB 定制金卡礼盒", price: 100, stock: 500, group: false, glyph: "Q" },
      { name: "壮泽堂 · 臻选礼包", price: 299, stock: 500, group: false, glyph: "壮" },
      { name: "联名贵金属纪念章", price: 88, stock: 300, group: false, glyph: "金" },
      { name: "拼团 · 黄金吊坠", price: 50, stock: 1000, group: true, glyph: "坠", joined: 13 },
      { name: "拼团 · 联名腕表", price: 200, stock: 1000, group: true, glyph: "表", joined: 6 },
      { name: "拼团 · 沉香礼盒", price: 120, stock: 600, group: true, glyph: "香", joined: 19 },
    ],
  };

  /* ---------------- 渲染 ---------------- */
  function renderDashboard() {
    const p = Number(state.price) / 1e18;
    const chg = state.changeBps / 100;
    setText("#heroPrice", priceText(p));
    setText("#statPrice", priceText(p));
    const chgEl = $("#heroChange");
    chgEl.textContent = (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%";
    chgEl.className = chg >= 0 ? "up" : "down";
    const sc = $("#statChange");
    if (sc) {
      sc.textContent = "24h " + (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%";
      sc.className = chg >= 0 ? "up" : "down";
    }
    setText("#statSupply", fmtToken(Number(state.supply) / 1e18));
    setText("#statBurned", fmtToken(Number(state.burned) / 1e18));
    const target = 10_000_000_000 - 300_000_000;
    const pct = Math.min(100, (Number(state.burned) / 1e18 / target) * 100);
    setText("#statBurnPct", "通缩进度 " + pct.toFixed(1) + "%");
    setText("#statTreasury", fmtNum(Number(state.treasury) / 1e18, 2));
    setText("#sideBurned", fmtToken(Number(state.burned) / 1e18));
    $("#sideBurnBar").style.width = pct.toFixed(2) + "%";

    const wrap = $("#nodeMiniList");
    wrap.innerHTML = state.nodes
      .map((n) => {
        const p2 = (n.sold / n.cap) * 100;
        return `<div class="nm-row"><span>${n.name}</span><div class="nm-bar"><i style="width:${p2.toFixed(
          1
        )}%"></i></div><em>${fmtToken(n.sold)} / ${fmtToken(n.cap)}</em></div>`;
      })
      .join("");
  }

  function renderNodeCards() {
    const grid = $("#nodeGrid");
    grid.innerHTML = state.nodes
      .map((n, i) => {
        const left = Math.max(0, n.cap - n.sold);
        const pct = (n.sold / n.cap) * 100;
        return `<div class="node-card ${left === 0 ? "sold" : ""}">
          <div class="tier">TIER ${String(i + 1).padStart(2, "0")} · ${n.weight}% 分红权重</div>
          <h4>${n.name}</h4>
          <div class="price">${fmtToken(n.price)}<small>USDT</small></div>
          <div class="seats"><span>剩余 ${fmtToken(left)} 席</span><span>已售 ${fmtToken(n.sold)}</span></div>
          <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
          <button class="btn btn-ghost" data-buynode="${i}" ${left === 0 ? "disabled" : ""}>${
          left === 0 ? "已售罄" : "认购节点"
        }</button>
        </div>`;
      })
      .join("");
    $$("[data-buynode]").forEach((b) => (b.onclick = () => buyNode(Number(b.dataset.buynode))));
  }

  function renderProducts() {
    const list = state.products
      .filter((p) => p && !p.hidden)
      .filter((p) => (state.tab === "group" ? p.group : !p.group));
    const grid = $("#productGrid");
    if (!list.length) {
      grid.innerHTML = `<div class="panel"><p class="hint">该分类暂无商品</p></div>`;
      return;
    }
    grid.innerHTML = list
      .map((p, idx) => {
        const realIndex = state.products.indexOf(p);
        const dots = p.group
          ? Array.from({ length: 20 })
              .map((_, i) => `<i class="${i < (p.joined || 0) ? "on" : ""}"></i>`)
              .join("")
          : "";
        return `<div class="product">
          <div class="product-img">
            <span class="tag">${p.group ? "20 人拼团" : "消费挖矿 5%"}</span>
            <div class="glyph">${p.glyph || "Q"}</div>
          </div>
          <div class="product-body">
            <h4>${p.name}</h4>
            <div class="sub">${p.group ? "满 20 单开团，未中单全额退" : "付款即到账 QNTB"}</div>
            <div class="product-price"><b>${fmtToken(p.price)}<small>USDT</small></b><span>库存 ${fmtToken(
          p.stock
        )}</span></div>
            ${p.group ? `<div class="dots">${dots}</div>` : ""}
            <button class="btn btn-gold" style="width:100%" data-buyproduct="${realIndex}">${
          p.group ? "参与拼团" : "立即购买"
        }</button>
          </div>
        </div>`;
      })
      .join("");
    $$("[data-buyproduct]").forEach(
      (b) => (b.onclick = () => buyProduct(Number(b.dataset.buyproduct)))
    );
  }

  $$(".tab").forEach((t) => {
    t.onclick = () => {
      $$(".tab").forEach((x) => x.classList.remove("active"));
      t.classList.add("active");
      state.tab = t.dataset.tab;
      renderProducts();
    };
  });

  function renderLayerTable(uplines) {
    const rows = [];
    for (let i = 0; i < 12; i++) {
      const up = uplines && uplines[i] ? uplines[i] : null;
      rows.push(`<div class="layer-row"><b>L${i + 1}</b><span>${up ? short(up) : "—"}</span>
        <span>${up ? "见点 0.1%" : "待绑定"}</span><span>${up ? "持卡" : "--"}</span></div>`);
    }
    $("#layerTable").innerHTML = rows.join("");
    $("#layerBars").innerHTML = Array.from({ length: 12 })
      .map(
        (_, i) =>
          `<div class="layer-bar"><i style="height:62%"></i><span>L${i + 1}</span></div>`
      )
      .join("");
  }

  /* ---------------- 链上读取 ---------------- */
  function bindReadContracts() {
    const c = CFG.contracts || {};
    for (const name of Object.keys(c)) {
      if (!ABI[name]) continue;
      state.readContract[name] = new ethers.Contract(c[name], ABI[name], state.read);
    }
  }

  async function loadChainData() {
    const rc = state.readContract;
    try {
      state.price = await rc.PriceOracle.price();
    } catch (e) {}
    try {
      state.changeBps = Number(await rc.PriceOracle.change24hBps());
    } catch (e) {
      state.changeBps = 0;
    }
    try {
      state.maxSupply = await rc.QNTBToken.MAX_SUPPLY();
      state.supply = await rc.QNTBToken.totalSupply();
      state.burned = state.maxSupply - state.supply;
    } catch (e) {}
    try {
      const usdtAddr = CFG.contracts.MockUSDT;
      const bal = await rc.MockUSDT.balanceOf(CFG.contracts.TreasuryPool);
      state.treasury = bal;
    } catch (e) {}

    try {
      state.nodes = [];
      const weights = [15, 15, 20, 20, 30];
      const names = ["普通节点", "进阶节点", "高级节点", "全球节点", "超级节点"];
      for (let i = 0; i < 5; i++) {
        const price = await rc.NodeSystem.priceUsdt(i);
        const sold = await rc.NodeSystem.sold(i);
        const cap = await rc.NodeSystem.maxNodes(i);
        state.nodes.push({
          name: names[i],
          price: Number(price) / 1e18,
          sold: Number(sold),
          cap: Number(cap),
          weight: weights[i],
        });
      }
    } catch (e) {}

    try {
      const n = Number(await rc.MallMining.productCount());
      // 按链上 ID 占位，保证下标 == 商品 ID（购买/拼团直接传下标）
      const arr = new Array(n).fill(null);
      for (let i = 0; i < n; i++) {
        const p = await rc.MallMining.productCore(i);
        let joined = 0;
        if (p.groupBuy) {
          try {
            const rid = await rc.MallMining.openRoundOfProduct(i);
            if (Number(rid) > 0) {
              const info = await rc.MallMining.roundInfo(rid);
              joined = info[0].length;
            }
          } catch (e) {}
        }
        arr[i] = {
          id: i,
          name: p.name,
          price: Number(p.price) / 1e18,
          stock: Number(p.stock),
          sold: Number(p.sold),
          group: p.groupBuy,
          glyph: p.name.slice(0, 1),
          hidden: !(p.exists && p.active && p.approved),
          joined,
        };
      }
      state.products = arr;
    } catch (e) {}

    renderDashboard();
    renderNodeCards();
    renderProducts();
    renderLayerTable(null);
    if (state.account) await loadAccountData();
  }

  async function loadAccountData() {
    const rc = state.readContract;
    const addr = state.account;
    try {
      const q = await rc.QNTBToken.balanceOf(addr);
      const u = await rc.MockUSDT.balanceOf(addr);
      setText("#walletQntb", fmtToken(Number(q) / 1e18));
      setText("#walletUsdt", fmtNum(Number(u) / 1e18, 2));
    } catch (e) {}
    try {
      const tier = Number(await rc.NodeSystem.tierOf(addr));
      const names = ["未开通", "普通节点", "进阶节点", "高级节点", "全球节点", "超级节点"];
      state.myNode = tier;
      setText("#walletNode", names[tier] || "未开通");
      const [pu, pt] = await rc.NodeSystem.pending(addr);
      setText("#nodePendingUsdt", fmtNum(Number(pu) / 1e18, 4));
      setText("#nodePendingToken", fmtToken(Number(pt) / 1e18));
      const cu = await rc.NodeSystem.claimedUsdt(addr);
      setText("#nodeClaimed", fmtNum(Number(cu) / 1e18, 4) + " USDT");
    } catch (e) {}
    try {
      const info = await rc.VisaCardVault.cardInfo(addr);
      setText("#cardStatus", info[0] ? "已激活" : "未激活");
      setText("#cardBalance", fmtNum(Number(info[1]) / 1e18, 2) + " USD");
      setText("#cardDeposited", fmtNum(Number(info[2]) / 1e18, 2) + " USD");
      setText("#cardSwiped", fmtNum(Number(info[3]) / 1e18, 2) + " USD");
      setText("#walletCard", info[0] ? "已激活" : "未激活");
      setText("#visaHolder", short(addr).toUpperCase());
    } catch (e) {}
    try {
      const lvl = Number(await rc.ReferralTree.partnerLevelOf(addr));
      setText("#teamLevel", "V" + lvl);
      $$(".lvl").forEach((l) => l.classList.toggle("on", Number(l.dataset.lvl) <= lvl));
      const nodes = await rc.ReferralTree.teamNodeCount(addr);
      const total = nodes.reduce((a, b) => a + Number(b), 0);
      setText("#teamNodes", fmtToken(total));
      const cards = await rc.ReferralTree.teamCards(addr);
      setText("#teamCards", fmtToken(Number(cards)));
      const ups = await rc.ReferralTree.uplines(addr);
      const real = (ups || []).filter((x) => x && x !== ZERO);
      setText("#teamDirect", real.length ? "1+" : "0");
      renderLayerTable(real);
      const link = location.origin + location.pathname + "?ref=" + addr;
      $("#refLink").value = link;
    } catch (e) {}
  }

  /* ---------------- 钱包 ---------------- */
  async function connect() {
    if (!window.ethereum) {
      toast("未检测到钱包", "请安装 MetaMask 或 Trust Wallet 后重试", "err");
      return;
    }
    try {
      await window.ethereum.request({ method: "eth_requestAccounts" });
      await ensureChain();
      state.provider = new ethers.BrowserProvider(window.ethereum);
      state.signer = await state.provider.getSigner();
      state.account = await state.signer.getAddress();
      const c = CFG.contracts || {};
      state.contract = {};
      for (const name of Object.keys(c)) {
        if (ABI[name]) state.contract[name] = new ethers.Contract(c[name], ABI[name], state.signer);
      }
      $("#connectBtn").textContent = short(state.account);
      $("#connectBtn").classList.remove("btn-gold");
      $("#connectBtn").classList.add("btn-ghost");
      setText("#visaHolder", short(state.account).toUpperCase());
      toast("钱包已连接", short(state.account), "ok");
      await loadAccountData();
    } catch (e) {
      toast("连接失败", e.shortMessage || e.message || "用户拒绝", "err");
    }
  }

  async function ensureChain() {
    const hexId = "0x" + Number(CFG.chainId).toString(16);
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: hexId }],
      });
    } catch (e) {
      if (e.code === 4902 || (e.data && e.data.originalError && e.data.originalError.code === 4902)) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: hexId,
              chainName: "BNB Smart Chain Testnet",
              nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
              rpcUrls: [CFG.rpc || "https://data-seed-prebsc-1-s1.binance.org:8545"],
              blockExplorerUrls: [CFG.explorer || "https://testnet.bscscan.com"],
            },
          ],
        });
      } else {
        throw e;
      }
    }
  }

  $("#connectBtn").onclick = connect;

  /* ---------------- 交互动作 ---------------- */
  const referrer = () => {
    const r = new URLSearchParams(location.search).get("ref");
    if (r && ethers.isAddress(r)) return r;
    const s = localStorage.getItem("qntb_ref");
    return s && ethers.isAddress(s) ? s : ZERO;
  };

  async function needWallet() {
    if (!state.account) {
      toast("请先连接钱包", "连接后即可在链上执行操作", "err");
      await connect();
      return false;
    }
    return true;
  }

  async function txToast(promise, pending, done) {
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = `<b>${pending}</b>等待钱包确认…`;
    $("#toastWrap").appendChild(t);
    try {
      const tx = await promise;
      t.innerHTML = `<b>${pending}</b>已提交 ${short(tx.hash)}，等待上链…`;
      await tx.wait();
      t.className = "toast ok";
      t.innerHTML = `<b>${done}</b>交易已确认`;
      setTimeout(() => t.remove(), 4000);
      return true;
    } catch (e) {
      t.className = "toast err";
      t.innerHTML = `<b>交易失败</b>${e.shortMessage || e.message || "已取消"}`;
      setTimeout(() => t.remove(), 5000);
      return false;
    }
  }

  /* 买入 */
  async function refreshQuote() {
    const p = Number(state.price) / 1e18;
    const buy = Number($("#buyInput").value || 0);
    const gross = p > 0 ? buy / p : 0;
    setText("#buyQuote", fmtToken(gross * 0.97) + " QNTB");
    setText("#buyTax", fmtToken(gross * 0.03) + " QNTB");
    setText("#buyPrice", priceText(p));

    const sell = Number($("#sellInput").value || 0);
    const out = sell * p;
    setText("#sellQuote", fmtNum(out, 2) + " USDT");
    setText("#sellTax", fmtToken(sell * 0.05) + " QNTB");
    setText("#sellBurn", fmtToken(sell * 0.05 * 0.6) + " QNTB");
    setText("#sellTaxRate", (state.changeBps <= -1000 ? "20%" : "5%"));
  }
  $("#buyInput").oninput = refreshQuote;
  $("#sellInput").oninput = refreshQuote;

  function demoBlock(name) {
    toast("演示模式", `合约尚未部署到 BSC 测试网，「${name}」不可上链。执行 npm run deploy:testnet 后自动切换真实交互。`, "err");
  }

  async function buyToken() {
    if (!state.swap) return toast("暂不开放", "本版为实体电商版：QNTB 未挂 DEX 交易对，买卖暂不开放；节点认购、商城下单、VISA 卡充值照常可用。", "err");
    if (!(await needWallet())) return;
    const amt = $("#buyInput").value;
    if (!amt || Number(amt) <= 0) return toast("请输入金额", "支付 USDT 数量需大于 0", "err");
    if (!state.live) return demoBlock("买入 QNTB");
    const v = ethers.parseUnits(Number(amt).toFixed(6), 18);
    const ok = await confirmModal("确认买入", `将支付 ${amt} USDT（含 3% 买入税），按实时价格成交。`);
    if (!ok) return;
    await state.contract.MockUSDT.approve(CFG.contracts.MockPair, v);
    const done = await txToast(
      state.contract.MockPair.buyWithUsdt(state.account, v),
      "买入 QNTB",
      "买入成功"
    );
    if (done) await loadChainData();
  }

  async function sellToken() {
    if (!state.swap) return toast("暂不开放", "本版为实体电商版：QNTB 未挂 DEX 交易对，卖出暂不开放。持有量可在资产总览查看。", "err");
    if (!(await needWallet())) return;
    const amt = $("#sellInput").value;
    if (!amt || Number(amt) <= 0) return toast("请输入数量", "卖出 QNTB 数量需大于 0", "err");
    if (!state.live) return demoBlock("卖出 QNTB");
    const v = ethers.parseUnits(Number(amt).toFixed(2), 18);
    const ok = await confirmModal("确认卖出", `卖出 ${amt} QNTB，成交额按池价全额结算，另从余额扣除 5% 卖税（其中 60% 销毁）。请保留至少 5% 余额用于扣税。`);
    if (!ok) return;
    await state.contract.QNTBToken.approve(CFG.contracts.MockPair, v);
    const done = await txToast(state.contract.MockPair.sell(v), "卖出 QNTB", "卖出成功");
    if (done) await loadChainData();
  }

  async function buyNode(idx) {
    if (!(await needWallet())) return;
    if (!state.live) return demoBlock("节点认购");
    const n = state.nodes[idx];
    const ok = await confirmModal(
      "认购节点",
      `认购「${n.name}」需支付 ${n.price} USDT，推广奖励 55% 即时结算。`
    );
    if (!ok) return;
    const v = ethers.parseUnits(String(n.price), 18);
    await state.contract.MockUSDT.approve(CFG.contracts.NodeSystem, v);
    const done = await txToast(
      state.contract.NodeSystem.buyNode(idx, referrer()),
      "认购节点",
      "节点认购成功"
    );
    if (done) await loadChainData();
  }

  async function buyProduct(idx) {
    if (!(await needWallet())) return;
    if (!state.live) return demoBlock("商城下单");
    const p = state.products[idx];
    const v = ethers.parseUnits(String(p.price), 18);
    const ok = await confirmModal(
      p.group ? "参与拼团" : "确认购买",
      p.group
        ? `参与「${p.name}」拼团，支付 ${p.price} USDT。满 20 单开团，未中单全额退回并获得 1% 参与奖。`
        : `购买「${p.name}」支付 ${p.price} USDT，即时获得订单金额 5% 等值 QNTB。`
    );
    if (!ok) return;
    await state.contract.MockUSDT.approve(CFG.contracts.MallMining, v);
    const done = await txToast(
      p.group
        ? state.contract.MallMining.joinGroup(idx, referrer())
        : state.contract.MallMining.buyProduct(idx, referrer()),
      p.group ? "参与拼团" : "商城下单",
      p.group ? "拼团已加入" : "下单成功"
    );
    if (done) await loadChainData();
  }

  async function depositCard() {
    if (!(await needWallet())) return;
    const amt = $("#cardInput").value;
    if (!amt || Number(amt) <= 0) return toast("请输入金额", "存入金额需大于 0", "err");
    if (!state.live) return demoBlock("VISA 卡充值");
    const v = ethers.parseUnits(Number(amt).toFixed(2), 18);
    const ok = await confirmModal(
      "确认充值",
      `存入 ${amt} USD，手续费 3.5%，其中 0.6% 进入合约池，12 层见点各 0.1%。`
    );
    if (!ok) return;
    await state.contract.MockUSDT.approve(CFG.contracts.VisaCardVault, v);
    const done = await txToast(
      state.contract.VisaCardVault.deposit(v, referrer()),
      "卡片充值",
      "充值成功"
    );
    if (done) await loadChainData();
  }

  async function claimNode() {
    if (!(await needWallet())) return;
    if (!state.live) return demoBlock("领取分红");
    const done = await txToast(state.contract.NodeSystem.claim(), "领取分红", "领取成功");
    if (done) await loadChainData();
  }

  $("#faucetBtn").onclick = async () => {
    if (!(await needWallet())) return;
    if (!state.live) return demoBlock("领取测试 U");
    const done = await txToast(
      state.contract.MockUSDT.mint(state.account, ethers.parseUnits("10000", 18)),
      "领取测试 U",
      "测试 U 已到账"
    );
    if (done) await loadAccountData();
  };

  $("#buyBtn").onclick = buyToken;
  $("#sellBtn").onclick = sellToken;
  $("#cardBtn").onclick = depositCard;
  $("#claimNodeBtn").onclick = claimNode;
  $("#copyRef").onclick = () => {
    const v = $("#refLink").value;
    if (!v || v.indexOf("http") !== 0) return toast("暂无链接", "请先连接钱包生成专属推广链接", "err");
    navigator.clipboard.writeText(v).then(
      () => toast("已复制", "推广链接已复制到剪贴板", "ok"),
      () => toast("复制失败", "请手动选择链接复制", "err")
    );
  };

  function calcCard() {
    const amt = Number($("#cardInput").value || 0);
    setText("#cardFee", fmtNum(amt * 0.035, 2));
    setText("#cardContract", fmtNum(amt * 0.006, 2));
    setText("#cardPoint", fmtNum(amt * 0.012, 2));
    setText("#cardNet", fmtNum(amt * 0.965, 2));
  }
  $("#cardInput").oninput = calcCard;
  $("#swipeInput").oninput = () => {
    const v = Number($("#swipeInput").value || 0);
    setText("#swipeOut", fmtToken(v * 7 * 5) + " QNTB");
  };

  /* ---------------- 启动 ---------------- */
  // 无 DEX 交易对（主网实体电商版）：买卖区置灰；无 MockUSDT 时隐藏测试水龙头
  function applyCapability() {
    if (!state.swap) {
      const notice = $("#swapNotice");
      if (notice) notice.style.display = "flex";
      $$(".trade-panel").forEach((p) => p.classList.add("is-off"));
      [["#buyBtn", "买入"], ["#sellBtn", "卖出"]].forEach(([sel, label]) => {
        const b = $(sel);
        if (b) {
          b.disabled = true;
          b.textContent = label + "（暂不开放）";
        }
      });
    }
    if (!state.faucet) {
      const f = $("#faucetBtn");
      if (f) f.style.display = "none";
    }
    if (state.swap) {
      // 已开池（测试网）：恢复真实交易口径
      if ($("#buyHint")) setText("#buyHint", "买入税 3%（50% LP 分红、50% 节点分红），按池价实时成交。");
      if ($("#sellHint")) setText("#sellHint", "卖出税 5% 从余额额外扣除（60% 销毁 / 40% 营销），熔断时升至 20%。");
    }
  }

  async function boot() {
    const ref = new URLSearchParams(location.search).get("ref");
    if (ref && ethers.isAddress(ref)) localStorage.setItem("qntb_ref", ref);

    setText("#footAddr", state.live ? short(CFG.contracts.QNTBToken) + " · " + (CFG.name || "BSC 测试网") : "合约未部署 · 演示模式");
    setText("#sideNet", (CFG.name || "BSC TESTNET") + (state.live ? " · LIVE" : " · DEMO"));
    setText("#topNet", CFG.name || "BSC 测试网");

    if (state.live) {
      state.read = new ethers.JsonRpcProvider(CFG.rpc, Number(CFG.chainId));
      bindReadContracts();
      await loadChainData();
    } else {
      state.price = BigInt(DEMO.price);
      state.changeBps = DEMO.changeBps;
      state.supply = BigInt(DEMO.supply) * 10n ** 18n;
      state.maxSupply = 10_000_000_000n * 10n ** 18n;
      state.burned = BigInt(DEMO.burned) * 10n ** 18n;
      state.treasury = BigInt(DEMO.treasury) * 10n ** 18n;
      state.nodes = DEMO.nodes.slice();
      state.products = DEMO.products.slice();
      renderDashboard();
      renderNodeCards();
      renderProducts();
      renderLayerTable(null);
    }
    calcCard();
    refreshQuote();
    applyCapability();
    const viewParam = new URLSearchParams(location.search).get("view");
    if (viewParam && TITLES[viewParam]) go(viewParam);
    setInterval(async () => {
      if (!state.live) {
        state.changeBps = 150 + Math.round(Math.random() * 260);
        renderDashboard();
      }
    }, 30000);
  }

  boot().catch((e) => console.error(e));
})();
