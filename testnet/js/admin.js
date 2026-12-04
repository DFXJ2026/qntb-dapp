/* QNTB 商城运营后台 · 全链上数据 */
(function () {
  const CFG = window.QNTB_CONFIG || { deployed: false, contracts: {}, rpc: "", startBlock: 0, chainId: 97 };
  const ABI = window.QNTB_ABI || {};
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const ZERO = "0x0000000000000000000000000000000000000000";

  const E = (n) => ethers.parseUnits(String(n), 18);
  const U = (v, d = 2) => Number(ethers.formatUnits(v ?? 0n, 18)).toLocaleString("zh-CN", { maximumFractionDigits: d });
  const N = (v, d = 0) => Number(v ?? 0).toLocaleString("zh-CN", { maximumFractionDigits: d });
  const short = (a) => (a && a !== ZERO ? a.slice(0, 6) + "…" + a.slice(-4) : "—");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39" }[c]));
  const timeOf = (t) => (t ? new Date(Number(t) * 1000).toLocaleString("zh-CN", { hour12: false }) : "—");
  const dateStr = (t) => (t ? new Date(Number(t) * 1000).toISOString().slice(0, 10) : "");
  const bps = (v) => (Number(v) / 100).toFixed(1).replace(/\.0$/, "") + "%";
  const dayStart = (d) => Math.floor(new Date(d).setHours(0, 0, 0, 0) / 1000);

  const TIER_NAMES = ["普通节点", "进阶节点", "高级节点", "全球节点", "超级节点"];
  const PARTNER = ["无", "V1", "V2", "V3", "V4", "V5"];

  const state = {
    read: null,
    signer: null,
    account: null,
    owner: null,
    view: "goods",
    goods: [],
    cats: [],
    orders: [],
    members: [],
    tiers: [],
    events: [],
    commissions: [],
    block: 0,
    price: 0n,
    chain: { totalSupply: 0n, burned: 0n, floor: 0n, reserve: 0n, minedOut: 0n },
    pools: {},
    sel: { cat: new Set(), goods: new Set(), sg: new Set() },
    pState: "active",
    oType: "all",
    loading: false,
  };

  const C = (name, runner) => new ethers.Contract(CFG.contracts[name], ABI[name], runner);

  function toast(title, msg, kind) {
    const el = document.createElement("div");
    el.className = "toast " + (kind || "ok");
    el.innerHTML = `<b>${esc(title)}</b>${esc(msg || "")}`;
    $("#admToast").appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function modal(title, html, actions) {
    $("#admModalTitle").textContent = title;
    $("#admModalText").innerHTML = html;
    const bar = $("#admModalActions");
    bar.innerHTML = "";
    (actions || []).forEach((a) => {
      const btn = document.createElement("button");
      btn.className = a.solid ? "btn btn-gold" : "btn btn-ghost";
      btn.style.padding = "9px 18px";
      btn.style.fontSize = "12px";
      btn.textContent = a.label;
      btn.onclick = () => {
        if (a.onClick) a.onClick(btn);
        else closeModal();
      };
      bar.appendChild(btn);
    });
    $("#admModal").classList.add("show");
  }
  function closeModal() {
    $("#admModal").classList.remove("show");
  }
  window.closeModal = closeModal;

  function needOwner() {
    if (!state.signer) {
      toast("需要钱包", "请先连接钱包（owner 地址才能提交链上管理操作）", "err");
      return true;
    }
    if (state.owner && state.account && state.account.toLowerCase() !== state.owner.toLowerCase()) {
      toast("权限不足", "当前钱包不是合约 owner，只能浏览不能改链上数据", "err");
      return true;
    }
    return false;
  }

  async function send(fn, label) {
    if (needOwner()) return false;
    try {
      toast(label, "已发起交易，等待上链…", "ok");
      const tx = await fn(state.signer);
      await tx.wait();
      toast(label, "上链成功", "ok");
      logAction(label, tx.hash);
      await loadAll();
      return true;
    } catch (e) {
      toast(label, (e.shortMessage || e.message || "失败").slice(0, 90), "err");
      return false;
    }
  }

  function logAction(label, hash) {
    const logs = JSON.parse(localStorage.getItem("qntb_adm_ops") || "[]");
    logs.unshift({ t: Date.now(), label, hash, who: state.account || "" });
    localStorage.setItem("qntb_adm_ops", JSON.stringify(logs.slice(0, 60)));
  }

  /* --------------------------- 读取 --------------------------- */

  async function loadAll() {
    if (!state.read) return;
    state.loading = true;
    try {
      const mall = C("MallMining", state.read);
      const tree = C("ReferralTree", state.read);
      const nodes = C("NodeSystem", state.read);
      const token = C("QNTBToken", state.read);
      const usdt = C("MockUSDT", state.read);
      const oracle = C("PriceOracle", state.read);
      const treasury = C("TreasuryPool", state.read);
      const vault = C("VisaCardVault", state.read);

      state.block = await state.read.getBlockNumber();
      state.owner = await mall.owner();
      state.price = await oracle.price();

      // 分类
      const cN = Number(await mall.categoryCount());
      state.cats = await Promise.all(
        Array.from({ length: cN }, async (_, i) => {
          const [name, enabled] = await mall.categoryInfo(i);
          return { id: i, name, enabled };
        })
      );

      // 商品
      const pN = Number(await mall.productCount());
      state.goods = await Promise.all(
        Array.from({ length: pN }, async (_, i) => {
          const c = await mall.productCore(i);
          const s = await mall.productSplit(i);
          return {
            id: i,
            name: c[0],
            image: c[1],
            sort: Number(c[2]),
            categoryId: Number(c[3]),
            price: c[4],
            originalPrice: c[5],
            cost: c[6],
            stock: Number(c[7]),
            sold: Number(c[8]),
            active: c[9],
            groupBuy: c[10],
            approved: c[11],
            exists: c[12],
            supplier: c[13],
            split: { c: Number(s[0]), d: Number(s[1]), t: Number(s[2]), p: Number(s[3]), j: Number(s[4]) },
          };
        })
      );

      // 订单
      const oN = Number(await mall.orderCount());
      const ids = Array.from({ length: Math.min(oN, 300) }, (_, k) => oN - 1 - k).reverse();
      state.orders = await Promise.all(
        ids.map(async (i) => {
          const o = await mall.orderInfo(i);
          return { id: i, buyer: o[0], productId: Number(o[1]), amount: o[2], kind: Number(o[3]), time: o[4] };
        })
      );

      // 会员
      const mN = Number(await tree.memberCount());
      const mIds = Array.from({ length: Math.min(mN, 120) }, (_, k) => mN - 1 - k).reverse();
      state.members = await Promise.all(
        mIds.map(async (i) => {
          const addr = await tree.memberAt(i);
          const [referrer, join, tier, partner, card] = await Promise.all([
            tree.referrerOf(addr),
            tree.joinTimeOf(addr),
            nodes.tierOf(addr),
            tree.partnerLevelOf(addr),
            tree.isCardHolder(addr),
          ]);
          return { idx: i + 1, addr, referrer, joinTime: Number(join), tier: Number(tier), partner: Number(partner), card };
        })
      );

      // 节点等级
      state.tiers = await Promise.all(
        Array.from({ length: 5 }, async (_, i) => {
          const [price, cap, sold, weight] = await Promise.all([
            nodes.priceUsdt(i),
            nodes.maxNodes(i),
            nodes.sold(i),
            nodes.divWeightBps(i),
          ]);
          return { i, name: TIER_NAMES[i], price, cap: Number(cap), sold: Number(sold), weight: Number(weight) };
        })
      );

      // 代币与池子
      const [supply, burned, floor, reserve, mined, tBal, mBal, vBal, nBal, plat] = await Promise.all([
        token.totalSupply(),
        token.burnedAmount(),
        token.BURN_FLOOR(),
        token.reserveBalance(),
        token.minedOut(),
        treasury ? usdt.balanceOf(CFG.contracts.TreasuryPool) : 0n,
        usdt.balanceOf(CFG.contracts.MallMining),
        usdt.balanceOf(CFG.contracts.VisaCardVault),
        usdt.balanceOf(CFG.contracts.NodeSystem),
        mall.supplierFeeBps(),
      ]);
      state.chain = { totalSupply: supply, burned, floor, reserve, minedOut: mined };
      state.pools = { treasury: tBal, mall: mBal, vault: vBal, nodes: nBal };
      state.supplierFeeBps = Number(plat);
      state.supplierEarned = {};
      state.supplierTier = {};
      for (const s of new Set(state.goods.filter((g) => g.exists && g.supplier !== ZERO).map((g) => g.supplier))) {
        state.supplierEarned[s] = await mall.supplierEarnings(s);
        state.supplierTier[s] = Number(await tree.selfTierOf(s));
      }

      // 事件流水
      await loadEvents(mall, nodes, vault);
      renderAll();
    } catch (e) {
      console.error(e);
      toast("读取失败", e.shortMessage || e.message, "err");
    } finally {
      state.loading = false;
    }
  }

  async function loadEvents(mall, nodes, vault) {
    const from = Math.max(CFG.startBlock || 0, state.block - 9000);
    const to = state.block;
    const chunk = 3000;
    const rows = [];
    const commissions = [];
    const blocks = new Map();
    const bt = async (bn) => {
      if (!blocks.has(bn)) {
        const b = await state.read.getBlock(bn);
        blocks.set(bn, Number(b.timestamp));
      }
      return blocks.get(bn);
    };

    for (let s = from; s <= to; s += chunk) {
      const e = Math.min(s + chunk - 1, to);
      const [nodeBuy, deposits, rewards, comms] = await Promise.all([
        nodes.queryFilter(nodes.filters.NodePurchased(), s, e).catch(() => []),
        vault.queryFilter(vault.filters.Deposited(), s, e).catch(() => []),
        mall.queryFilter(mall.filters.RewardPaid(), s, e).catch(() => []),
        mall.queryFilter(mall.filters.SupplierCommission(), s, e).catch(() => []),
      ]);
      for (const l of nodeBuy) {
        const t = await bt(l.blockNumber);
        rows.push({ time: t, member: l.args.user, biz: `节点认购 ${TIER_NAMES[Number(l.args.tier) - 1] || ""}`, flow: "out", amount: l.args.price, order: `T${l.args.tier}`, ref: l.transactionHash });
      }
      for (const l of deposits) {
        const t = await bt(l.blockNumber);
        rows.push({ time: t, member: l.args.user, biz: "VISA 卡充值", flow: "out", amount: l.args.amount, order: "CARD", ref: l.transactionHash });
      }
      for (const l of rewards) {
        const t = await bt(l.blockNumber);
        rows.push({ time: t, member: l.args.upline, biz: `推广奖励·${KIND_NAMES[l.args.kind] || l.args.kind}`, flow: "in", amount: l.args.amount, order: "PROMO", ref: l.transactionHash });
      }
      for (const l of comms) {
        const t = await bt(l.blockNumber);
        commissions.push({ time: t, supplier: l.args.supplier, order: Number(l.args.orderId), amount: l.args.amount });
      }
    }
    // 商城 / 拼团订单流水直接取订单台账，金额精确且与「订单管理」一致
    for (const o of state.orders) {
      rows.push({ time: Number(o.time), member: o.buyer, biz: o.kind === 2 ? "拼团参与" : "商城订单", flow: "out", amount: o.amount, order: "#" + o.id, ref: "" });
    }
    state.events = rows.sort((a, b) => b.time - a.time).slice(0, 300);
    state.commissions = commissions.sort((a, b) => b.time - a.time);
  }

  const KIND_NAMES = { direct: "直推", team: "团队", point: "见点", mining: "挖矿", join: "参与奖", group: "拼团" };

  /* --------------------------- 渲染 --------------------------- */

  function renderAll() {
    renderCats();
    renderGoodsList();
    renderPublishCats();
    renderOrders();
    renderMembers();
    renderTiers();
    renderFinance();
    renderStats();
    renderSupplier();
    renderPerm();
    renderFootprint();
  }

  function thumb(g) {
    if (g.image) return `<img class="pd-thumb" src="${esc(g.image)}" alt="" />`;
    return `<span class="pd-thumb">${esc((g.name || "Q").slice(0, 1))}</span>`;
  }

  function catName(id) {
    const c = state.cats.find((x) => x.id === Number(id));
    return c ? c.name : "—";
  }

  function renderCats() {
    const kw = ($("#catSearch").value || "").trim();
    const rows = state.cats.filter((c) => !kw || c.name.includes(kw));
    $("#catBody").innerHTML =
      rows
        .map((c) => {
          const cnt = state.goods.filter((g) => g.exists && g.categoryId === c.id).length;
          return `<tr>
        <td><input type="checkbox" class="cat-pick" data-id="${c.id}" /></td>
        <td>${c.id}</td><td>${esc(c.name)}</td><td class="num">${cnt}</td>
        <td><span class="badge ${c.enabled ? "on" : "off"}">${c.enabled ? "开启" : "关闭"}</span></td>
        <td>
          <button class="mini-btn" data-cat-toggle="${c.id}" data-to="${c.enabled ? 0 : 1}">${c.enabled ? "关闭" : "开启"}</button>
          <button class="mini-btn danger" data-cat-del="${c.id}">删除</button>
        </td></tr>`;
        })
        .join("") || `<tr><td colspan="6" class="empty">还没有分类，先「添加一级分类」</td></tr>`;
    $("#catStat").innerHTML = `分类总数 <b>${state.cats.length}</b>　开启 <b>${state.cats.filter((c) => c.enabled).length}</b>`;
    $("#catNote").textContent = `合约 MallMining · 分类 ${state.cats.length} 个 · 数据块 ${N(state.block)}`;
  }

  function filteredGoods() {
    const st = state.pState;
    const cat = $("#plCat").value;
    const kw = ($("#plKw").value || "").trim().toLowerCase();
    return state.goods
      .filter((g) => g.exists)
      .filter((g) => (st === "all" ? true : st === "active" ? g.active : !g.active))
      .filter((g) => (!cat ? true : String(g.categoryId) === cat))
      .filter((g) => (!kw ? true : String(g.id) === kw || g.name.toLowerCase().includes(kw)))
      .sort((a, b) => a.sort - b.sort || a.id - b.id);
  }

  function renderGoodsList() {
    const all = state.goods.filter((g) => g.exists);
    $("#cntActive").textContent = all.filter((g) => g.active).length;
    $("#cntWh").textContent = all.filter((g) => !g.active).length;
    $("#cntAll").textContent = all.length;

    const rows = filteredGoods();
    $("#plBody").innerHTML =
      rows
        .map(
          (g) => `<tr>
      <td><input type="checkbox" class="pl-pick" data-id="${g.id}" /></td>
      <td>${g.id}</td><td class="num">${g.sort}</td>
      <td>${thumb(g)}${esc(g.name)}<div class="goods-meta"><span class="badge ${g.groupBuy ? "gold" : "off"}">${g.groupBuy ? "拼团 20 中 1" : "普通商品"}</span>${g.supplier !== ZERO ? `<span class="badge warn">供应商商品</span>` : ""}${!g.approved ? `<span class="badge bad">待审核</span>` : ""}</div></td>
      <td class="num">${U(g.cost)} U</td>
      <td class="num">${U(g.price)} U</td>
      <td class="num">${N(g.stock)}</td>
      <td class="num">${N(g.sold)}</td>
      <td><span class="badge ${g.active ? "on" : "off"}">${g.active ? "上架中" : "仓库中"}</span></td>
      <td>
        <button class="mini-btn" data-g-edit="${g.id}">编辑</button>
        <button class="mini-btn" data-g-toggle="${g.id}" data-to="${g.active ? 0 : 1}">${g.active ? "下架" : "上架"}</button>
      </td></tr>`
        )
        .join("") || `<tr><td colspan="10" class="empty">当前筛选下没有商品</td></tr>`;
  }

  function renderPublishCats() {
    const opts = state.cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
    $("#npCat").innerHTML = opts || `<option value="0">默认分类</option>`;
    $("#plCat").innerHTML = `<option value="">全部</option>` + opts;
    $("#sgCat").innerHTML = `<option value="">全部</option>` + opts;
  }

  function renderOrders() {
    const t = state.oType;
    const fType = $("#ofType").value;
    const member = ($("#ofMember").value || "").trim().toLowerCase();
    const kw = ($("#ofKw").value || "").trim().toLowerCase();
    const no = ($("#ofNo").value || "").trim().replace("#", "");
    const from = $("#ofFrom").value ? dayStart($("#ofFrom").value) : 0;
    const to = $("#ofTo").value ? dayStart($("#ofTo").value) + 86399 : 0;

    const rows = state.orders.filter((o) => {
      const g = state.goods.find((x) => x.id === o.productId);
      const supplier = g && g.supplier !== ZERO;
      if (t === "self" && (o.kind === 2 || supplier)) return false;
      if (t === "supplier" && !supplier) return false;
      if (t === "group" && o.kind !== 2) return false;
      if (fType && String(o.kind) !== fType) return false;
      if (member && !o.buyer.toLowerCase().includes(member)) return false;
      if (kw && !(String(o.productId) === kw || (g && g.name.toLowerCase().includes(kw)))) return false;
      if (no && String(o.id) !== no) return false;
      if (from && o.time < from) return false;
      if (to && o.time > to) return false;
      return true;
    });

    $("#orderBody").innerHTML =
      rows
        .slice()
        .reverse()
        .map((o) => {
          const g = state.goods.find((x) => x.id === o.productId);
          const supplier = g && g.supplier !== ZERO;
          return `<tr>
        <td class="mono">#${o.id}</td><td class="mono">${timeOf(o.time)}</td>
        <td class="mono">${short(o.buyer)}</td>
        <td>${esc(g ? g.name : "商品 #" + o.productId)}</td>
        <td><span class="badge ${o.kind === 2 ? "gold" : "off"}">${o.kind === 2 ? "拼团" : "普通"}</span></td>
        <td>${supplier ? "供应商" : "平台自营"}</td>
        <td class="num">${U(o.amount)} U</td>
        <td><span class="badge on">已完成</span></td></tr>`;
        })
        .join("") || `<tr><td colspan="8" class="empty">没有符合条件的订单</td></tr>`;

    const gmv = rows.reduce((s, o) => s + o.amount, 0n);
    $("#orderStat").innerHTML = `订单总数 <b>${rows.length}</b>　GMV <b>${U(gmv, 2)} U</b>　链上订单台账 <b>${state.orders.length}</b> 笔`;
  }

  function renderMembers() {
    const id = ($("#mfId").value || "").trim();
    const addr = ($("#mfAddr").value || "").trim().toLowerCase();
    const ref = ($("#mfRef").value || "").trim().replace("#", "");
    const tier = $("#mfTier").value;
    const from = $("#mfFrom").value ? dayStart($("#mfFrom").value) : 0;

    const rows = state.members.filter((m) => {
      if (id && String(m.idx) !== id) return false;
      if (addr && !m.addr.toLowerCase().includes(addr)) return false;
      if (ref && !(String(m.idx) === ref || m.referrer.toLowerCase().includes(ref))) return false;
      if (tier && String(m.tier) !== tier) return false;
      if (from && m.joinTime < from) return false;
      return true;
    });

    $("#memberBody").innerHTML =
      rows
        .slice()
        .reverse()
        .map(
          (m) => `<tr>
      <td>#${m.idx}</td>
      <td class="mono">${m.referrer === ZERO ? "—" : short(m.referrer)}</td>
      <td class="mono">${short(m.addr)}</td>
      <td class="mono">${timeOf(m.joinTime)}</td>
      <td>${m.tier ? `<span class="badge gold">${TIER_NAMES[m.tier - 1]}</span>` : `<span class="badge off">无节点</span>`}</td>
      <td>${m.partner ? `<span class="badge warn">${PARTNER[m.partner]}</span>` : "—"}</td>
      <td>${m.card ? `<span class="badge on">持卡</span>` : `<span class="badge off">未持卡</span>`}</td>
      <td>
        <button class="mini-btn" data-m-tier="${m.addr}">改等级</button>
        <button class="mini-btn" data-m-ref="${m.addr}">改推荐人</button>
        <button class="mini-btn danger" data-m-del="${m.addr}">删除</button>
      </td></tr>`
        )
        .join("") || `<tr><td colspan="8" class="empty">没有符合条件的会员</td></tr>`;

    $("#memberStat").innerHTML = `列表总数 <b>${rows.length}</b>　链上会员总数 <b>${state.members.length}</b>　持卡 <b>${state.members.filter((m) => m.card).length}</b>　节点 <b>${state.members.filter((m) => m.tier > 0).length}</b>`;
  }

  function renderTiers() {
    $("#tierBody").innerHTML = state.tiers
      .map(
        (t) => `<tr>
      <td>${t.name}</td>
      <td class="num">${N(t.cap)}</td>
      <td class="num">${N(t.sold)} <span class="badge off">${t.cap ? ((t.sold / t.cap) * 100).toFixed(1) + "%" : "—"}</span></td>
      <td class="num">${U(t.price)} U</td>
      <td class="num">${bps(t.weight)}</td>
      <td><button class="mini-btn" data-t-edit="${t.i}">修改</button></td></tr>`
      )
      .join("");
  }

  function eventRows() {
    const member = ($("#ffMember").value || "").trim().toLowerCase();
    const order = ($("#ffOrder").value || "").trim().replace("#", "");
    const biz = $("#ffBiz").value;
    const flow = $("#ffFlow").value;
    const from = $("#ffFrom").value ? dayStart($("#ffFrom").value) : 0;
    const to = $("#ffTo").value ? dayStart($("#ffTo").value) + 86399 : 0;
    return state.events.filter((e) => {
      if (member && !e.member.toLowerCase().includes(member)) return false;
      if (order && String(e.order).replace("#", "") !== order) return false;
      if (biz === "order" && !e.biz.startsWith("商城")) return false;
      if (biz === "node" && !e.biz.startsWith("节点")) return false;
      if (biz === "card" && !e.biz.startsWith("VISA")) return false;
      if (biz === "reward" && !e.biz.startsWith("推广")) return false;
      if (flow && e.flow !== flow) return false;
      if (from && e.time < from) return false;
      if (to && e.time > to) return false;
      return true;
    });
  }

  function renderFinance() {
    const rows = eventRows();
    $("#usdtBody").innerHTML =
      rows
        .map(
          (e) => `<tr>
      <td class="mono">${timeOf(e.time)}</td>
      <td class="mono">${short(e.member)}</td>
      <td>${esc(e.biz)}</td>
      <td>${e.flow === "in" ? `<span class="badge on">收入</span>` : `<span class="badge bad">支出</span>`}</td>
      <td class="num">${U(e.amount)} U</td>
      <td class="num" title="链上未记录余额快照">—</td>
      <td class="num" title="链上未记录余额快照">—</td>
      <td class="mono">${esc(e.order)}</td></tr>`
        )
        .join("") || `<tr><td colspan="8" class="empty">该区间没有链上流水</td></tr>`;
    const sum = rows.filter((e) => e.flow === "out").reduce((s, e) => s + e.amount, 0n);
    $("#usdtStat").innerHTML = `流水条数 <b>${rows.length}</b>　支出合计 <b>${U(sum)} U</b>　区间块高 <b>${N(state.block)}</b>`;

    // 会员 USDT
    const bId = ($("#bfId").value || "").trim();
    const bTier = $("#bfTier").value;
    const bMin = Number($("#bfMin").value || 0);
    const list = state.members.filter((m) => (!bId || String(m.idx) === bId) && (!bTier ? true : String(m.tier) === bTier));
    $("#balBody").innerHTML = list
      .slice()
      .reverse()
      .map((m) => `<tr>
      <td>#${m.idx}</td><td class="mono">${short(m.addr)}</td>
      <td>${m.tier ? TIER_NAMES[m.tier - 1] : "无节点"}</td>
      <td class="num" data-usdt="${m.addr}">读取中…</td>
      <td class="num" data-qntb="${m.addr}">读取中…</td>
      <td class="num">—</td></tr>`)
      .join("") || `<tr><td colspan="6" class="empty">没有会员</td></tr>`;
    (async () => {
      const usdt = C("MockUSDT", state.read);
      const token = C("QNTBToken", state.read);
      for (const m of list.slice(-60)) {
        const [u, q] = await Promise.all([usdt.balanceOf(m.addr), token.balanceOf(m.addr)]);
        const cu = document.querySelector(`[data-usdt="${m.addr}"]`);
        const cq = document.querySelector(`[data-qntb="${m.addr}"]`);
        if (cu) cu.textContent = U(u) + " U";
        if (cq) cq.textContent = U(q, 2);
      }
    })();
    $("#balStat").innerHTML = `会员 <b>${list.length}</b>　余额快照逐地址读取 <b>${Math.min(list.length, 60)}</b> 条`;

    // QNTB
    const ch = state.chain;
    $("#qntbKpi").innerHTML = [
      ["总发行量", U(ch.totalSupply, 0), "BEP-20 · 固定上限"],
      ["已销毁", U(ch.burned, 0), "卖税 60% 销毁"],
      ["流通占比", ((Number(ch.totalSupply) / Number(ch.totalSupply || 1)) * 100).toFixed(0) + "%", "销毁下限 30 亿枚"],
      ["挖矿已产出", U(ch.minedOut, 0), "消费 + 刷卡挖矿"],
    ]
      .map(([k, v, s]) => `<div class="kpi"><span>${k}</span><strong>${v}</strong><em>${s}</em></div>`)
      .join("");
    const pct = (a, b) => (Number(b) ? Math.min(100, (Number(a) / Number(b)) * 100) : 0);
    $("#qbSupply").textContent = U(ch.totalSupply, 0);
    $("#qbBurn").textContent = U(ch.burned, 0);
    $("#qbFloor").textContent = U(ch.floor, 0);
    $("#qbReserve").textContent = U(ch.reserve, 0);
    $("#qbSupplyBar").style.width = "100%";
    $("#qbBurnBar").style.width = pct(ch.burned, ch.totalSupply) + "%";
    $("#qbFloorBar").style.width = pct(ch.floor, ch.totalSupply) + "%";
    $("#qbReserveBar").style.width = pct(ch.reserve, ch.totalSupply) + "%";
  }

  function renderStats() {
    const gmv = state.orders.reduce((s, o) => s + o.amount, 0n);
    const cards = state.members.filter((m) => m.card).length;
    const nodesSold = state.tiers.reduce((s, t) => s + t.sold, 0);
    const poolSum = Object.values(state.pools).reduce((s, v) => s + v, 0n);
    $("#statKpi").innerHTML = [
      ["会员总数", N(state.members.length), "链上绑定地址"],
      ["订单总数", N(state.orders.length), "含拼团订单"],
      ["累计 GMV", U(gmv, 0) + " U", "订单金额合计"],
      ["持卡会员", N(cards), "VISA 卡激活"],
      ["节点售出", N(nodesSold), "五级席位合计"],
      ["销毁数量", U(state.chain.burned, 0), "通缩进度"],
      ["底池储备", U(poolSum, 0) + " U", "国库/商城/卡/节点"],
      ["当前币价", "$" + Number(ethers.formatUnits(state.price, 18)).toFixed(8), "PriceOracle"],
    ]
      .map(([k, v, s]) => `<div class="kpi"><span>${k}</span><strong style="font-size:20px">${v}</strong><em>${s}</em></div>`)
      .join("");

    $("#statTiers").innerHTML = state.tiers
      .map((t) => `<div class="chart-row"><span>${t.name}</span><i style="width:${t.cap ? Math.max(2, (t.sold / t.cap) * 100) : 2}%"></i><b>${N(t.sold)} / ${N(t.cap)}</b></div>`)
      .join("");

    const all = state.goods.filter((g) => g.exists);
    const groups = all.filter((g) => g.groupBuy).length;
    const sup = all.filter((g) => g.supplier !== ZERO).length;
    $("#statGoods").innerHTML = [
      ["商品总数", all.length], ["上架中", all.filter((g) => g.active).length],
      ["拼团商品", groups], ["供应商商品", sup], ["销量合计", all.reduce((s, g) => s + g.sold, 0)],
    ]
      .map(([k, v]) => `<div class="chart-row"><span>${k}</span><i style="width:${all.length ? Math.min(100, Math.max(2, (v / Math.max(all.length, 1)) * 100)) : 2}%"></i><b>${N(v)}</b></div>`)
      .join("");

    $("#statPools").innerHTML = [
      ["国库护盘池", state.pools.treasury], ["商城合约", state.pools.mall],
      ["VISA 卡托管", state.pools.vault], ["节点分红池", state.pools.nodes],
    ]
      .map(([k, v]) => `<div class="chart-row"><span>${k}</span><i style="width:${Math.min(100, (Number(v) / Math.max(1, Number(poolSum))) * 100)}%"></i><b>${U(v, 0)} U</b></div>`)
      .join("");
  }

  function suppliers() {
    const map = new Map();
    for (const g of state.goods) {
      if (!g.exists || g.supplier === ZERO) continue;
      if (!map.has(g.supplier)) map.set(g.supplier, { addr: g.supplier, goods: 0, firstTime: 0, tier: 0 });
      const s = map.get(g.supplier);
      s.goods += 1;
    }
    return Array.from(map.values()).map((s, i) => {
      const m = state.members.find((x) => x.addr.toLowerCase() === s.addr.toLowerCase());
      return { ...s, id: i + 1, tier: (state.supplierTier && state.supplierTier[s.addr]) || (m ? m.tier : 0), firstTime: m ? m.joinTime : 0, earned: (state.supplierEarned && state.supplierEarned[s.addr]) || 0n };
    });
  }

  function renderSupplier() {
    const rows = suppliers();
    const addr = ($("#sfAddr").value || "").trim().toLowerCase();
    const stateQ = $("#sfState").value;
    const list = rows.filter((s) => (!addr || s.addr.toLowerCase().includes(addr)) && (!stateQ || (stateQ === "on" ? s.tier === 5 : s.tier !== 5)));
    $("#supBody").innerHTML =
      list
        .map(
          (s) => `<tr>
      <td>${s.id}</td><td class="mono">${short(s.addr)}</td><td class="mono">${short(s.addr)}</td>
      <td>${s.tier ? TIER_NAMES[s.tier - 1] : "无节点"}</td>
      <td class="mono">${timeOf(s.firstTime)}</td>
      <td><span class="badge ${s.tier === 5 ? "on" : "off"}">${s.tier === 5 ? "已入驻" : "未入驻"}</span></td>
      <td class="num">${U(s.earned)} U</td></tr>`
        )
        .join("") || `<tr><td colspan="7" class="empty">还没有供应商发布商品</td></tr>`;
    $("#supStat").innerHTML = `供应商 <b>${list.length}</b>　商品 <b>${state.goods.filter((g) => g.exists && g.supplier !== ZERO).length}</b>　提成比例 <b>${bps(state.supplierFeeBps || 0)}</b>`;
    $("#sgSup").innerHTML = `<option value="">全部</option>` + rows.map((s) => `<option value="${s.addr}">#${s.id} ${short(s.addr)}</option>`).join("");

    // 供应商商品
    const sgState = $("#sgState").value;
    const sgCat = $("#sgCat").value;
    const sgKw = ($("#sgKw").value || "").trim().toLowerCase();
    const sgSup = $("#sgSup").value;
    const sgMin = Number($("#sgMin").value || 0);
    const sgMax = Number($("#sgMax").value || 0);
    const goods = state.goods.filter((g) => {
      if (!g.exists || g.supplier === ZERO) return false;
      if (sgState === "pending" && g.approved) return false;
      if (sgState === "on" && !(g.approved && g.active)) return false;
      if (sgState === "off" && (g.active || !g.approved)) return false;
      if (sgCat && String(g.categoryId) !== sgCat) return false;
      if (sgKw && !(String(g.id) === sgKw || g.name.toLowerCase().includes(sgKw))) return false;
      if (sgSup && g.supplier !== sgSup) return false;
      const p = Number(ethers.formatUnits(g.price, 18));
      if (sgMin && p < sgMin) return false;
      if (sgMax && p > sgMax) return false;
      return true;
    });
    $("#sgBody").innerHTML =
      goods
        .map(
          (g) => `<tr>
      <td><input type="checkbox" class="sg-pick" data-id="${g.id}" /></td>
      <td>${g.id}</td><td class="num">${g.sort}</td>
      <td>${thumb(g)}${esc(g.name)}</td>
      <td class="num">${U(g.price)} U</td><td class="num">${N(g.stock)}</td><td class="num">${N(g.sold)}</td>
      <td class="mono">${short(g.supplier)}</td>
      <td>${!g.approved ? `<span class="badge warn">待审核</span>` : g.active ? `<span class="badge on">已上架</span>` : `<span class="badge off">已下架</span>`}</td>
      <td>
        <button class="mini-btn ${g.approved ? "danger" : "solid"}" data-sg-appr="${g.id}" data-to="${g.approved ? 0 : 1}">${g.approved ? "撤销审核" : "通过审核"}</button>
        <button class="mini-btn" data-sg-toggle="${g.id}" data-to="${g.active ? 0 : 1}">${g.active ? "下架" : "上架"}</button>
      </td></tr>`
        )
        .join("") || `<tr><td colspan="10" class="empty">没有供应商商品</td></tr>`;

    // 提成明细
    const efOrder = ($("#efOrder").value || "").trim().replace("#", "");
    const efAddr = ($("#efAddr").value || "").trim().toLowerCase();
    const fees = state.commissions.filter((c) => (!efOrder || String(c.order) === efOrder) && (!efAddr || c.supplier.toLowerCase().includes(efAddr)));
    $("#feeBody").innerHTML =
      fees
        .map((c, i) => {
          const o = state.orders.find((x) => x.id === c.order);
          return `<tr>
        <td>${i + 1}</td><td class="mono">${timeOf(c.time)}</td>
        <td class="mono">${short(c.supplier)}</td>
        <td class="mono">#${c.order}</td>
        <td class="num">${o ? U(o.amount) : "—"} U</td>
        <td class="num">${U(c.amount)} U</td>
        <td><span class="badge on">已结算</span></td></tr>`;
        })
        .join("") || `<tr><td colspan="7" class="empty">还没有提成记录</td></tr>`;
    const fsum = fees.reduce((s, c) => s + c.amount, 0n);
    $("#feeStat").innerHTML = `提成条数 <b>${fees.length}</b>　提成合计 <b>${U(fsum)} U</b>`;
    $("#feeNote").textContent =
      state.supplierFeeBps > 0
        ? `供应商提成 ${bps(state.supplierFeeBps)} 在订单结算时即时打给供应商（链上即时结算，故提现状态为已结算）。`
        : "合约当前提成比例为 0%，供应商订单暂不产生提成；点击「提成比例设置」写入 setSupplierFeeBps 后生效。";
  }

  function renderPerm() {
    const ownerAddr = state.owner || "";
    const ops = JSON.parse(localStorage.getItem("qntb_adm_operators") || "[]");
    const rows = [
      `<tr><td>合约 Owner</td><td class="mono">${short(ownerAddr)}</td><td>全部管理权限、参数、资金地址</td><td><span class="badge gold">链上</span></td><td><span class="badge on">生效</span></td></tr>`,
      ...ops.map(
        (o) => `<tr><td>${esc(o.role)}</td><td class="mono">${short(o.addr)}</td><td>${esc(o.scope || "只读")}</td><td><span class="badge off">本地</span></td><td><span class="badge off">待绑定</span></td></tr>`
      ),
    ];
    $("#permBody").innerHTML = rows.join("");
  }

  function renderFootprint() {
    const m = CFG.deployed ? (CFG.name || "链上") : "未部署";
    $("#adminNet").textContent = `${m} · #${N(state.block)}`;
    $("#chainChip").textContent = CFG.deployed ? `${CFG.name || "链上"} · ${N(state.block)}` : "未部署";
  }

  function renderAllExtra() {}

  /* --------------------------- 视图切换 --------------------------- */

  const TITLES = {
    goods: ["商品管理", "商品分类、发布商品、商品列表与分润设置，字段直读链上合约。"],
    orders: ["订单管理", "平台自营 / 供应商 / 拼团三类订单，按链上台账筛选、导出。"],
    members: ["会员管理", "全部会员与节点等级，支持改等级、改推荐人、导出。"],
    finance: ["财务管理", "USDT 明细、会员余额、QNTB 通缩数据。"],
    system: ["系统设置", "权限管理与前台装修。"],
    stats: ["数据统计", "链上聚合的运营看板。"],
    supplier: ["供应商管理", "供应商入驻、商品审核与提成明细。"],
  };

  function go(view) {
    state.view = view;
    $$("#adminNav a").forEach((a) => a.classList.toggle("active", a.dataset.view === view));
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === "v-" + view));
    $("#admTitle").textContent = TITLES[view][0];
    $("#admSub").textContent = TITLES[view][1];
  }

  function subtabInit(group, panelHandler) {
    $$(`[data-sub="${group}"] .subtab`).forEach((btn) => {
      btn.onclick = () => {
        $$(`[data-sub="${group}"] .subtab`).forEach((b) => b.classList.toggle("active", b === btn));
        const panel = btn.dataset.panel;
        $$(".view.active .panel").forEach((p) => p.classList.add("hide"));
        const el = $("#p-" + panel);
        if (el) el.classList.remove("hide");
        if (panelHandler) panelHandler(panel);
      };
    });
  }

  /* --------------------------- 交互：商品 --------------------------- */

  function bindGoods() {
    subtabInit("goods", (p) => {
      if (p === "publish") renderPublishCats();
    });
    $("#btnAddCat").onclick = () =>
      modal(
        "添加一级分类",
        `<div class="form-grid two"><div class="full" style="grid-column:span 2"><label>分类名称</label><input id="newCatName" placeholder="例如：健康礼盒" /></div></div>`,
        [
          { label: "取消" },
          {
            label: "创建",
            solid: true,
            onClick: async () => {
              const v = $("#newCatName").value.trim();
              if (!v) return toast("名称不能为空", "请输入分类名称", "err");
              closeModal();
              await send((s) => C("MallMining", s).addCategory(v), "添加分类");
            },
          },
        ]
      );

    $("#catSearch").oninput = renderCats;
    $("#catAll").onchange = (e) => $$(".cat-pick").forEach((c) => (c.checked = e.target.checked));

    document.querySelectorAll("[data-cat-act]").forEach((b) => {
      b.onclick = async () => {
        const ids = $$(".cat-pick").filter((c) => c.checked).map((c) => Number(c.dataset.id));
        if (!ids.length) return toast("未选择", "先勾选分类", "err");
        const act = b.dataset.catAct;
        if (act === "del") {
          for (const id of ids) await send((s) => C("MallMining", s).removeCategory(id), `删除分类 #${id}`);
        } else {
          const on = act === "on";
          for (const id of ids) await send((s) => C("MallMining", s).setCategoryEnabled(id, on), `${on ? "开启" : "关闭"}分类 #${id}`);
        }
      };
    });

    // 发布
    const sum = () => {
      const c = Number($("#npC").value || 0), d = Number($("#npD").value || 0), t = Number($("#npT").value || 0), p = Number($("#npP").value || 0), j = Number($("#npJ").value || 0);
      const tot = c + d + t + p + j;
      $("#npSum").textContent = `合计 ${tot}% · 平台留存 ${Math.max(0, 100 - tot)}%${tot > 100 ? " · 超过 100% 会被合约拒绝" : ""}`;
      $("#npSum").style.color = tot > 100 ? "#e59089" : "";
    };
    ["npC", "npD", "npT", "npP", "npJ"].forEach((id) => ($("#" + id).oninput = sum));
    $("#npGroup").onchange = (e) => {
      if (e.target.value === "1") {
        $("#npD").value = 0;
        $("#npJ").value = 19;
        $("#npT").value = 25;
        $("#npP").value = 12;
        $("#npC").value = 15;
      } else {
        $("#npD").value = 30;
        $("#npJ").value = 0;
      }
      sum();
    };
    sum();

    $("#btnPublish").onclick = async () => {
      const name = $("#npName").value.trim();
      const price = Number($("#npPrice").value || 0);
      if (!name) return toast("缺少商品名称", "商品名称必填", "err");
      if (price <= 0) return toast("价格无效", "现价必须大于 0", "err");
      const group = $("#npGroup").value === "1";
      const active = $("#npActive").value === "1";
      const args = [
        name,
        $("#npImage").value.trim(),
        Number($("#npSort").value || 0),
        E(price),
        E(Number($("#npOriginal").value || 0)),
        E(Number($("#npCost").value || 0)),
        Number($("#npStock").value || 0),
        Number($("#npCat").value || 0),
        group,
      ];
      const ok = await send((s) => C("MallMining", s).addProductFull(...args), "发布商品");
      if (!ok) return;
      const id = Number(await C("MallMining", state.read).productCount()) - 1;
      const sp = [Number($("#npC").value || 0), Number($("#npD").value || 0), Number($("#npT").value || 0), Number($("#npP").value || 0), Number($("#npJ").value || 0)];
      await send((s) => C("MallMining", s).setProductSplit(id, sp[0], sp[1], sp[2], sp[3], sp[4]), "写入分润比例");
      if (active) await send((s) => C("MallMining", s).setProductStatus(id, true), "上架商品");
      toast("发布完成", `${name} · ID ${id}`, "ok");
      await loadAll();
    };

    $("#btnResetPublish").onclick = () => {
      $("#npName").value = "";
      $("#npImage").value = "";
      $("#npImages").value = "";
      $("#npSort").value = 10;
      $("#npStock").value = 500;
      $("#npPrice").value = 100;
      $("#npOriginal").value = 168;
      $("#npCost").value = 60;
      $("#npGroup").value = "0";
      $("#npC").value = 15;
      $("#npD").value = 30;
      $("#npT").value = 25;
      $("#npP").value = 12;
      $("#npJ").value = 0;
      sum();
    };

    // 商品列表
    $$("[data-pstate]").forEach((b) => {
      b.onclick = () => {
        state.pState = b.dataset.pstate;
        $$("[data-pstate]").forEach((x) => x.classList.toggle("active", x === b));
        renderGoodsList();
      };
    });
    ["plCat", "plKw"].forEach((id) => ($("#" + id).oninput = renderGoodsList));
    $("#plSearch").onclick = renderGoodsList;
    $("#plAll").onchange = (e) => $$(".pl-pick").forEach((c) => (c.checked = e.target.checked));
    $("#plUp").onclick = () => batchGoods(true);
    $("#plDown").onclick = () => batchGoods(false);
    $("#plDel").onclick = async () => {
      const ids = $$(".pl-pick").filter((c) => c.checked).map((c) => Number(c.dataset.id));
      if (!ids.length) return toast("未选择", "先勾选商品", "err");
      if (!confirm(`确认删除 ${ids.length} 个商品？软删除，历史订单不受影响`)) return;
      await send((s) => C("MallMining", s).batchRemoveProducts(ids), "批量删除商品");
    };
    $("#plExport").onclick = () => exportCsv("QNTB-商品列表", ["ID", "排序", "商品", "分类", "成本价", "价格", "库存", "销量", "状态", "拼团"], filteredGoods().map((g) => [g.id, g.sort, g.name, catName(g.categoryId), U(g.cost), U(g.price), g.stock, g.sold, g.active ? "上架中" : "仓库中", g.groupBuy ? "是" : "否"]));
  }

  async function batchGoods(active) {
    const ids = $$(".pl-pick").filter((c) => c.checked).map((c) => Number(c.dataset.id));
    if (!ids.length) return toast("未选择", "先勾选商品", "err");
    await send((s) => C("MallMining", s).batchSetProductStatus(ids, active), `批量${active ? "上架" : "下架"}`);
  }

  function editGoods(id) {
    const g = state.goods.find((x) => x.id === id);
    if (!g) return;
    modal(
      `编辑商品 #${id}`,
      `<div class="form-grid">
        <div class="full" style="grid-column:span 3"><label>商品名称</label><input id="egName" value="${esc(g.name)}" /></div>
        <div><label>排序</label><input id="egSort" type="number" value="${g.sort}" /></div>
        <div><label>库存</label><input id="egStock" type="number" value="${g.stock}" /></div>
        <div><label>一级分类</label><select id="egCat">${state.cats.map((c) => `<option value="${c.id}" ${c.id === g.categoryId ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
        <div><label>现价 U</label><input id="egPrice" type="number" value="${Number(ethers.formatUnits(g.price, 18))}" /></div>
        <div><label>原价 U</label><input id="egOrig" type="number" value="${Number(ethers.formatUnits(g.originalPrice, 18))}" /></div>
        <div><label>成本 U</label><input id="egCost" type="number" value="${Number(ethers.formatUnits(g.cost, 18))}" /></div>
        <div class="full" style="grid-column:span 3"><label>主图 URL</label><input id="egImage" value="${esc(g.image)}" /></div>
      </div>
      <div class="split-box">
        <h5>分润设置 ${g.groupBuy ? "（拼团商品：直推 0%，参与奖 19%）" : "（普通商品 15/30/25/12）"}</h5>
        <div class="split-grid">
          <div><label>合约 %</label><input id="egC" type="number" value="${g.split.c / 100}" /></div>
          <div><label>直推 %</label><input id="egD" type="number" value="${g.split.d / 100}" /></div>
          <div><label>团队 %</label><input id="egT" type="number" value="${g.split.t / 100}" /></div>
          <div><label>见点 %</label><input id="egP" type="number" value="${g.split.p / 100}" /></div>
          <div><label>参与奖 %</label><input id="egJ" type="number" value="${g.split.j / 100}" /></div>
        </div>
        <div class="split-sum">是否拼团产品：${g.groupBuy ? "是（20 中 1）" : "否"} · 平台留存 ${100 - (g.split.c + g.split.d + g.split.t + g.split.p + g.split.j) / 100}%</div>
      </div>`,
      [
        { label: "取消" },
        {
          label: "保存",
          solid: true,
          onClick: async () => {
            closeModal();
            const info = [
              id,
              $("#egName").value.trim(),
              $("#egImage").value.trim(),
              Number($("#egSort").value || 0),
              E(Number($("#egPrice").value || 0)),
              E(Number($("#egOrig").value || 0)),
              E(Number($("#egCost").value || 0)),
              Number($("#egStock").value || 0),
              Number($("#egCat").value || 0),
            ];
            await send((s) => C("MallMining", s).updateProduct(...info), "保存商品信息");
            const sp = ["egC", "egD", "egT", "egP", "egJ"].map((x) => Math.round(Number($("#" + x).value || 0) * 100));
            await send((s) => C("MallMining", s).setProductSplit(id, sp[0], sp[1], sp[2], sp[3], sp[4]), "保存分润设置");
            await loadAll();
          },
        },
      ]
    );
  }

  /* --------------------------- 交互：订单/会员/节点 --------------------------- */

  function bindOrders() {
    subtabInit("orders");
    $$("[data-otype]").forEach((b) => {
      b.onclick = () => {
        state.oType = b.dataset.otype;
        $$("[data-otype]").forEach((x) => x.classList.toggle("active", x === b));
        renderOrders();
      };
    });
    ["ofType", "ofMember", "ofKw", "ofNo", "ofStatus", "ofFrom", "ofTo"].forEach((id) => {
      const el = $("#" + id);
      if (el) el.oninput = renderOrders;
      if (el) el.onchange = renderOrders;
    });
    $("#ofSearch").onclick = renderOrders;
    $("#ofExport").onclick = () => {
      const rows = state.orders.map((o) => {
        const g = state.goods.find((x) => x.id === o.productId);
        return [o.id, timeOf(o.time), o.buyer, g ? g.name : o.productId, o.kind === 2 ? "拼团" : "普通", g && g.supplier !== ZERO ? "供应商" : "平台自营", U(o.amount), "已完成"];
      });
      exportCsv("QNTB-订单", ["订单编号", "时间", "会员", "商品", "类型", "归属", "金额", "状态"], rows);
    };
  }

  function bindMembers() {
    subtabInit("members");
    ["mfId", "mfAddr", "mfRef", "mfTier", "mfFrom"].forEach((id) => {
      const el = $("#" + id);
      if (el) el.oninput = renderMembers;
      if (el) el.onchange = renderMembers;
    });
    $("#mfSearch").onclick = renderMembers;
    const csv = () => exportCsv("QNTB-会员", ["会员ID", "推荐人", "钱包地址", "注册时间", "节点等级", "合伙人", "持卡"], state.members.map((m) => [m.idx, m.referrer === ZERO ? "" : m.referrer, m.addr, timeOf(m.joinTime), m.tier ? TIER_NAMES[m.tier - 1] : "无节点", PARTNER[m.partner], m.card ? "持卡" : "未持卡"]));
    $("#mfExportX").onclick = csv;
    $("#mfExport").onclick = csv;

    $("#mfAdd").onclick = () =>
      modal(
        "添加会员",
        `<div class="form-grid two">
          <div class="full" style="grid-column:span 2"><label>钱包地址</label><input id="nmAddr" placeholder="0x…" /></div>
          <div class="full" style="grid-column:span 2"><label>推荐人地址（可空）</label><input id="nmRef" placeholder="0x…" /></div>
        </div>`,
        [
          { label: "取消" },
          {
            label: "绑定",
            solid: true,
            onClick: async () => {
              const a = $("#nmAddr").value.trim();
              const r = $("#nmRef").value.trim() || ZERO;
              if (!ethers.isAddress(a)) return toast("地址无效", "请输入合法 0x 地址", "err");
              closeModal();
              await send((s) => C("ReferralTree", s).adminBind(a, r), "添加会员");
            },
          },
        ]
      );

    $("#btnAddTier").onclick = () => toast("添加等级", "五级节点体系固定为 5 档，新增档位需改合约；这里可修改现有档位的价格与席位", "err");
  }

  function bindTierActions() {}

  /* --------------------------- 财务 / 系统 --------------------------- */

  function bindFinance() {
    subtabInit("finance");
    $$("#ffQuick button").forEach((b) => {
      b.onclick = () => {
        $$("#ffQuick button").forEach((x) => x.classList.toggle("active", x === b));
        const q = b.dataset.q;
        const now = new Date();
        let from = "", to = "";
        const fmt = (d) => d.toISOString().slice(0, 10);
        if (q === "today") (from = fmt(now)), (to = fmt(now));
        else if (q === "yest") {
          const y = new Date(now.getTime() - 864e5);
          from = fmt(y);
          to = fmt(y);
        } else {
          const n = Number(q);
          from = fmt(new Date(now.getTime() - n * 864e5));
          to = fmt(now);
        }
        $("#ffFrom").value = from;
        $("#ffTo").value = to;
        renderFinance();
      };
    });
    ["ffMember", "ffOrder", "ffBiz", "ffFlow", "ffFrom", "ffTo"].forEach((id) => {
      const el = $("#" + id);
      if (el) el.oninput = renderFinance;
      if (el) el.onchange = renderFinance;
    });
    $("#ffSearch").onclick = renderFinance;
    $("#ffExport").onclick = () => exportCsv("QNTB-USDT明细", ["时间", "会员", "业务类型", "收支", "金额", "来源"], eventRows().map((e) => [timeOf(e.time), e.member, e.biz, e.flow === "in" ? "收入" : "支出", U(e.amount), e.order]));
    ["bfId", "bfTier", "bfMin"].forEach((id) => ($("#" + id).oninput = renderFinance));
    $("#bfSearch").onclick = renderFinance;
    $("#bfExport").onclick = () =>
      exportCsv("QNTB-会员USDT", ["会员ID", "钱包地址", "节点等级", "USDT余额", "QNTB余额"], state.members.map((m) => [m.idx, m.addr, m.tier ? TIER_NAMES[m.tier - 1] : "无节点", "见链上快照", "见链上快照"]));
  }

  function bindSystem() {
    subtabInit("system");
    $("#btnAddRole").onclick = () =>
      modal(
        "添加角色",
        `<div class="form-grid two">
          <div><label>角色名称</label><input id="roleName" placeholder="例如：运营 / 客服 / 财务" /></div>
          <div><label>权限范围</label><select id="roleScope"><option>只读</option><option>商品与订单</option><option>会员与财务</option></select></div>
        </div>
        <p class="note">链上只有 owner 具备签名权，本地角色用于值班分工记录。</p>`,
        [
          { label: "取消" },
          {
            label: "保存",
            solid: true,
            onClick: () => {
              const ops = JSON.parse(localStorage.getItem("qntb_adm_operators") || "[]");
              ops.push({ role: $("#roleName").value || "未命名角色", addr: "", scope: $("#roleScope").value });
              localStorage.setItem("qntb_adm_operators", JSON.stringify(ops));
              closeModal();
              renderPerm();
              toast("已保存", "角色已记入本地台账", "ok");
            },
          },
        ]
      );

    $("#btnAddOp").onclick = () =>
      modal(
        "添加操作员",
        `<div class="form-grid two">
          <div><label>角色</label><input id="opRole" value="操作员" /></div>
          <div><label>钱包地址</label><input id="opAddr" placeholder="0x…" /></div>
        </div>
        <p class="note">操作员地址不改变链上权限；真正提权需把 owner 转给多签并加入该地址。</p>`,
        [
          { label: "取消" },
          {
            label: "保存",
            solid: true,
            onClick: () => {
              const ops = JSON.parse(localStorage.getItem("qntb_adm_operators") || "[]");
              ops.push({ role: $("#opRole").value || "操作员", addr: $("#opAddr").value.trim(), scope: "只读" });
              localStorage.setItem("qntb_adm_operators", JSON.stringify(ops));
              closeModal();
              renderPerm();
              toast("已保存", "操作员已记入本地台账", "ok");
            },
          },
        ]
      );

    $$("[data-log]").forEach((b) => {
      b.onclick = () => {
        const kind = b.dataset.log;
        const ops = JSON.parse(localStorage.getItem("qntb_adm_ops") || "[]");
        if (kind === "op") {
          modal("操作日志", ops.length ? `<div class="note">${ops.map((o) => `${timeOf(o.t / 1000)} · ${esc(o.label)} · <span class="mono">${short(o.hash)}</span>`).join("<br/>")}</div>` : `<p class="note">本机还没有从后台发出的链上操作。</p>`);
        } else if (kind === "login") {
          modal("登录日志", `<p class="note">当前账号 ${short(state.account || "")} · 浏览器本地记录，未接服务端登录体系。</p>`);
        } else {
          modal("会员登录日志", `<p class="note">会员端 DApp 为钱包直连，不产生账号登录；如需行为日志需接入索引服务。</p>`);
        }
      };
    });

    // 装修
    const deco = JSON.parse(localStorage.getItem("qntb_deco") || "{}");
    $("#dc1").value = deco.b1 || "";
    $("#dc2").value = deco.b2 || "";
    $("#dc3").value = deco.b3 || "";
    $("#dcIcon").value = deco.icon || "";
    $("#dcSlogan").value = deco.slogan || "消费即挖矿，链上即结算";
    $("#btnSaveDecor").onclick = () => {
      localStorage.setItem(
        "qntb_deco",
        JSON.stringify({ b1: $("#dc1").value, b2: $("#dc2").value, b3: $("#dc3").value, icon: $("#dcIcon").value, slogan: $("#dcSlogan").value })
      );
      toast("已保存", "装修配置存入本机 localStorage", "ok");
    };
    $("#btnPreviewDecor").onclick = () =>
      modal("装修预览", `<div class="note">广告语：${esc($("#dcSlogan").value)}<br/>轮播图 ${[$("#dc1").value, $("#dc2").value, $("#dc3").value].filter(Boolean).length} 张 · 图标 ${$("#dcIcon").value ? "已设置" : "未设置"}<br/>仅本机预览，未写入链上。</div>`);
  }

  /* --------------------------- 供应商 --------------------------- */

  function bindSupplier() {
    subtabInit("supplier");
    ["sfMember", "sfSup", "sfAddr", "sfState"].forEach((id) => {
      const el = $("#" + id);
      if (el) el.oninput = renderSupplier;
      if (el) el.onchange = renderSupplier;
    });
    $("#sfSearch").onclick = renderSupplier;
    $("#sfAdd").onclick = () =>
      modal(
        "添加新供应商",
        `<div class="form-grid two">
          <div class="full" style="grid-column:span 2"><label>供应商钱包地址</label><input id="nsAddr" placeholder="0x…" /></div>
          <div class="full" style="grid-column:span 2"><label>备注</label><input id="nsNote" placeholder="主营类目 / 联系人" /></div>
        </div>
        <p class="note">链上规则：只有超级节点（tier 5）可调用 publishProduct 发布商品，发布后需 owner 审核才可上架。</p>`,
        [
          { label: "取消" },
          {
            label: "登记",
            solid: true,
            onClick: async () => {
              const a = $("#nsAddr").value.trim();
              if (!ethers.isAddress(a)) return toast("地址无效", "请输入合法地址", "err");
              const g = state.goods.find((x) => x.supplier.toLowerCase() === a.toLowerCase());
              closeModal();
              if (g) toast("已登记", "该地址已发布过商品，可直接在「供应商商品」审核", "ok");
              else toast("待发布", "该地址尚无供应商商品，需其本人以超级节点身份调用 publishProduct", "err");
            },
          },
        ]
      );
    $("#sfFee").onclick = () =>
      modal(
        "供应商提成比例",
        `<div class="form-grid two">
          <div><label>提成比例（%）</label><input id="sfBps" type="number" value="${(state.supplierFeeBps || 0) / 100}" step="0.1" /></div>
          <div><label>说明</label><input disabled value="订单结算时即时打给供应商" /></div>
        </div>`,
        [
          { label: "取消" },
          {
            label: "写入链上",
            solid: true,
            onClick: async () => {
              const v = Math.round(Number($("#sfBps").value || 0) * 100);
              closeModal();
              await send((s) => C("MallMining", s).setSupplierFeeBps(v), "设置供应商提成");
            },
          },
        ]
      );

    ["sgState", "sgCat", "sgKw", "sgSup", "sgMin", "sgMax"].forEach((id) => {
      const el = $("#" + id);
      if (el) el.oninput = renderSupplier;
      if (el) el.onchange = renderSupplier;
    });
    $("#sgSearch").onclick = renderSupplier;
    $("#sgAll").onchange = (e) => $$(".sg-pick").forEach((c) => (c.checked = e.target.checked));
    $("#sgUp").onclick = async () => {
      const ids = $$(".sg-pick").filter((c) => c.checked).map((c) => Number(c.dataset.id));
      if (!ids.length) return toast("未选择", "先勾选商品", "err");
      const unapproved = ids.filter((id) => !(state.goods.find((g) => g.id === id) || {}).approved);
      if (unapproved.length) return toast("需先审核", `商品 ${unapproved.join(",")} 未审核，不能上架`, "err");
      await send((s) => C("MallMining", s).batchSetProductStatus(ids, true), "批量上架供应商商品");
    };
    $("#sgDown").onclick = async () => {
      const ids = $$(".sg-pick").filter((c) => c.checked).map((c) => Number(c.dataset.id));
      if (!ids.length) return toast("未选择", "先勾选商品", "err");
      await send((s) => C("MallMining", s).batchSetProductStatus(ids, false), "批量下架供应商商品");
    };
    $("#sgExport").onclick = () =>
      exportCsv("QNTB-供应商商品", ["ID", "商品", "价格", "库存", "销量", "供应商", "状态"], state.goods.filter((g) => g.exists && g.supplier !== ZERO).map((g) => [g.id, g.name, U(g.price), g.stock, g.sold, g.supplier, !g.approved ? "待审核" : g.active ? "已上架" : "已下架"]));

    ["efId", "efMember", "efAddr", "efOrder"].forEach((id) => ($("#" + id).oninput = renderSupplier));
    $("#efSearch").onclick = renderSupplier;
  }

  /* --------------------------- 通用 --------------------------- */

  function exportCsv(name, headers, rows) {
    const csv = [headers.join(","), ...rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("已导出", `${rows.length} 行 · ${name}.csv`, "ok");
  }

  /* --------------------------- 事件委托 --------------------------- */

  document.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-g-edit],[data-g-toggle],[data-cat-toggle],[data-cat-del],[data-m-tier],[data-m-ref],[data-m-del],[data-t-edit],[data-sg-appr],[data-sg-toggle]");
    if (!t) return;
    const d = t.dataset;
    if (d.gEdit !== undefined) return editGoods(Number(d.gEdit));
    if (d.gToggle !== undefined) return send((s) => C("MallMining", s).setProductStatus(Number(d.gToggle), d.to === "1"), "切换商品状态");
    if (d.catToggle !== undefined) return send((s) => C("MallMining", s).setCategoryEnabled(Number(d.catToggle), d.to === "1"), "切换分类状态");
    if (d.catDel !== undefined) return send((s) => C("MallMining", s).removeCategory(Number(d.catDel)), "删除分类");
    if (d.tEdit !== undefined) return editTier(Number(d.tEdit));
    if (d.sgAppr !== undefined) return send((s) => C("MallMining", s).approveProduct(Number(d.sgAppr), d.to === "1"), "供应商商品审核");
    if (d.sgToggle !== undefined) return send((s) => C("MallMining", s).setProductStatus(Number(d.sgToggle), d.to === "1"), "切换供应商商品状态");

    if (d.mTier) {
      const m = state.members.find((x) => x.addr === d.mTier);
      return modal(
        `修改等级 · #${m ? m.idx : ""}`,
        `<div class="form-grid two"><div><label>节点等级</label><select id="mtTier">${TIER_NAMES.map((n, i) => `<option value="${i + 1}" ${m && m.tier === i + 1 ? "selected" : ""}>${n}</option>`).join("")}<option value="0" ${m && !m.tier ? "selected" : ""}>取消节点</option></select></div>
        <div><label>地址</label><input disabled value="${short(d.mTier)}" /></div></div>
        <p class="note">改等级会先结算旧等级待领分红，再同步团队 12 层节点统计。</p>`,
        [
          { label: "取消" },
          {
            label: "写入链上",
            solid: true,
            onClick: async () => {
              const tier = Number($("#mtTier").value);
              closeModal();
              await send((s) => C("NodeSystem", s).adminSetUserTier(d.mTier, tier), "修改节点等级");
            },
          },
        ]
      );
    }
    if (d.mRef) {
      const m = state.members.find((x) => x.addr === d.mRef);
      return modal(
        `修改推荐人 · #${m ? m.idx : ""}`,
        `<div class="form-grid two"><div class="full" style="grid-column:span 2"><label>新推荐人地址</label><input id="mrRef" value="${m && m.referrer !== ZERO ? m.referrer : ""}" placeholder="0x…" /></div></div>
        <p class="note">会先回滚旧链的团队节点/持卡统计，改线后重新累加到新链，最多回溯 12 层。</p>`,
        [
          { label: "取消" },
          {
            label: "写入链上",
            solid: true,
            onClick: async () => {
              const r = $("#mrRef").value.trim() || ZERO;
              if (r !== ZERO && !ethers.isAddress(r)) return toast("地址无效", "请输入合法地址", "err");
              closeModal();
              await send((s) => C("ReferralTree", s).adminSetReferrer(d.mRef, r), "修改推荐人");
            },
          },
        ]
      );
    }
    if (d.mDel) {
      if (!confirm("确认删除该会员？会解除绑定并回滚团队统计")) return;
      return send((s) => C("ReferralTree", s).adminUnbind(d.mDel), "删除会员");
    }
  });

  function editTier(i) {
    const t = state.tiers[i];
    modal(
      `修改节点等级 · ${t.name}`,
      `<div class="form-grid two">
        <div><label>认购价（USDT）</label><input id="etPrice" type="number" value="${Number(ethers.formatUnits(t.price, 18))}" /></div>
        <div><label>席位上限</label><input id="etCap" type="number" value="${t.cap}" /></div>
      </div>
      <p class="note">分红权重 ${bps(t.weight)} 由合约初始化，改动需升级合约；价格与席位即时生效。</p>`,
      [
        { label: "取消" },
        {
          label: "写入链上",
          solid: true,
          onClick: async () => {
            const price = E(Number($("#etPrice").value || 0));
            const cap = Number($("#etCap").value || 0);
            closeModal();
            await send((s) => C("NodeSystem", s).setTier(i, price, cap), `修改 ${t.name}`);
          },
        },
      ]
    );
  }

  /* --------------------------- 启动 --------------------------- */

  async function connect() {
    if (!window.ethereum) return toast("未检测到钱包", "请安装 MetaMask 或使用内置钱包打开", "err");
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      await provider.send("eth_requestAccounts", []);
      const signer = await provider.getSigner();
      state.signer = signer;
      state.account = await signer.getAddress();
      const net = await provider.getNetwork();
      if (CFG.chainId && Number(net.chainId) !== Number(CFG.chainId)) {
        try {
          await window.ethereum.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: "0x" + Number(CFG.chainId).toString(16) }],
          });
        } catch (e) {
          toast("链不一致", `钱包在 chainId ${net.chainId}，后台配置为 ${CFG.chainId}，请在钱包手动切换`, "err");
        }
      }
      $("#admConnect").textContent = short(state.account);
      toast("钱包已连接", short(state.account) + (state.account.toLowerCase() === (state.owner || "").toLowerCase() ? " · owner" : " · 只读"), "ok");
    } catch (e) {
      toast("连接失败", e.shortMessage || e.message, "err");
    }
  }

  async function boot() {
    $("#admConnect").onclick = connect;
    $("#admModal").onclick = (e) => {
      if (e.target.id === "admModal") closeModal();
    };
    $$("#adminNav a").forEach((a) => (a.onclick = () => go(a.dataset.view)));
    bindGoods();
    bindOrders();
    bindMembers();
    bindFinance();
    bindSystem();
    bindSupplier();

    if (!CFG.deployed) {
      $("#admBanner").style.display = "flex";
      $("#admBanner").innerHTML = "尚未检测到链上部署：先在本地节点跑 <b style='margin:0 4px'>npm run seed:local</b> 或部署 BSC 测试网，刷新后后台即读真实链上数据。";
      $("#chainChip").textContent = "未部署";
      $("#adminNet").textContent = "未部署";
      return;
    }

    state.read = new ethers.JsonRpcProvider(CFG.rpc || undefined, CFG.chainId, { staticNetwork: true });
    try {
      const net = await state.read.getNetwork();
      $("#chainChip").textContent = `${CFG.name || "链上"} · ${Number(net.chainId)}`;
    } catch (e) {
      $("#admBanner").style.display = "flex";
      $("#admBanner").textContent = "RPC 连接失败：" + (e.shortMessage || e.message) + "（若为本地节点，请确认 npx hardhat node 已启动）";
    }
    await loadAll();

    // 支持 ?m=orders&t=list 直达某个菜单/次级标签
    const q = new URLSearchParams(location.search);
    const m = q.get("m");
    if (m && TITLES[m]) {
      go(m);
      const t = q.get("t");
      if (t) {
        const btn = $('.view.active .subtab[data-panel="' + t + '"]') || $('.view.active .subtab[data-otype="' + t + '"]');
        if (btn) btn.onclick();
      }
    }
  }

  window.addEventListener("DOMContentLoaded", boot);
})();
