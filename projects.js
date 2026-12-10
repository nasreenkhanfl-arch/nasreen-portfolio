// ponytail: keyword read, not a model. Swap the matcher for Gemini when a key is allowed on the page.
const INTENTS = [
  ["Refund", ["refund", "money back", "return this", "return the"]],
  ["Password", ["password", "locked out", "sign in", "login"]],
  ["Appointment", ["appointment", "reschedule", "cancel my visit", "book a"]],
  ["Billing", ["bill", "charged", "charge", "invoice", "payment"]],
  ["Order status", ["order", "track", "delivery", "package", "hasn't arrived", "has not arrived"]]
];
const HANDOFF = ["agent", "human", "representative", "talk to someone", "real person", "a person"];
const HEAT = ["useless", "frustrated", "angry", "third time", "worst", "ridiculous", "still waiting", "again"];

const SAMPLE = [
  "Where is my order? This is the third time I have asked",
  "Track the package, I want a human",
  "Order status, talk to an agent, still waiting",
  "The package hasn't arrived and this is useless",
  "I want a refund, your bot is useless",
  "Money back now, let me talk to a representative",
  "How do I return this? I am frustrated",
  "What is the return window?",
  "Why was I charged twice? I need a real person",
  "The bill is wrong again, talk to an agent",
  "Send me the invoice",
  "I am locked out, reset my password",
  "Password reset please",
  "Can't sign in, send me to an agent",
  "I need to book an appointment",
  "Reschedule my visit",
  "Cancel my visit, I want a human",
  "What are your hours?",
  "Thanks, that worked",
  "How long is standard shipping?",
  "Still waiting on the order, agent please",
  "Worst support, I want a refund and a representative",
  "Where is my payment receipt?"
];

const ORDERS = {
  "NL-1042": { item: "headphones", status: "delivered", total: "$89", refund: true },
  "NL-1088": { item: "lamp", status: "shipped", total: "$42", refund: false },
  "NL-1101": { item: "kettle", status: "processing", total: "$36", refund: false }
};
const FAQ = [
  { q: ["shipping", "how long", "delivery time"], a: "Standard shipping is 3 to 5 days. A shipped order shows tracking on the order." },
  { q: ["return window", "how long do i have"], a: "A delivered order can be refunded within 30 days. Give me the order number and I will start it." }
];

const DAYS = [
  ["The day after tomorrow", ["day after", "परसों", "ఎల్లుండి"]],
  ["Tomorrow", ["tomorrow", "कल", "రేపు"]],
  ["Monday", ["monday", "सोमवार", "సోమవారం"]],
  ["Tuesday", ["tuesday", "मंगलवार", "మంగళవారం"]]
];
const DAY_HI = {
  "Tomorrow": "कल",
  "The day after tomorrow": "परसों",
  "Monday": "सोमवार",
  "Tuesday": "मंगलवार"
};
const DAY_TE = {
  "Tomorrow": "రేపు",
  "The day after tomorrow": "ఎల్లుండి",
  "Monday": "సోమవారం",
  "Tuesday": "మంగళవారం"
};

function readChat(line) {
  const text = line.toLowerCase();
  let intent = "Other";
  for (const [name, keys] of INTENTS) {
    if (keys.some(key => text.includes(key))) {
      intent = name;
      break;
    }
  }
  return {
    text: line.trim(),
    intent,
    handoff: HANDOFF.some(key => text.includes(key)),
    heat: HEAT.some(key => text.includes(key))
  };
}

function analyse(lines) {
  const chats = lines.map(readChat).filter(chat => chat.text);
  const by = {};
  for (const chat of chats) {
    if (!by[chat.intent]) by[chat.intent] = { intent: chat.intent, n: 0, handoff: 0, heat: 0 };
    by[chat.intent].n += 1;
    if (chat.handoff) by[chat.intent].handoff += 1;
    if (chat.heat) by[chat.intent].heat += 1;
  }
  const journeys = Object.values(by).sort((a, b) => b.handoff - a.handoff || b.heat - a.heat || b.n - a.n);
  const fix = journeys.filter(journey => journey.handoff > 0).slice(0, 3);
  const handoffs = chats.filter(chat => chat.handoff).length;
  const fixable = fix.reduce((sum, journey) => sum + journey.handoff, 0);
  const points = chats.length ? Math.round((fixable * 0.5) / chats.length * 100) : 0;
  return {
    chats: chats.length,
    handoffs,
    heat: chats.filter(chat => chat.heat).length,
    journeys,
    fix,
    points
  };
}

function storeReply(message, state) {
  const text = message.toLowerCase();
  const found = message.match(/NL-\d+/i);
  if (found) state.lastId = found[0].toUpperCase();
  const orderId = state.lastId || "";
  const order = ORDERS[orderId];
  const wantsHuman = /agent|human|person|representative|someone/.test(text);
  const wantsRefund = /refund|money back|return this|return the/.test(text);
  const wantsOrder = /order|track|where is|status|package/.test(text);
  if (wantsHuman) {
    const done = state.actions.length ? state.actions.join(" ") : "No action taken yet.";
    const which = order ? ` Last order ${orderId}, ${order.item}, ${order.status}.` : "";
    return { tool: "handover", text: `Handing you to a person, with this summary.${which} ${done}` };
  }
  if (wantsRefund) {
    if (!order) return { tool: "start_refund", text: "I can start a refund once I have the order number. Try NL-1042, NL-1088, or NL-1101." };
    if (!order.refund) return { tool: "check_order", text: `${orderId} is ${order.status} (${order.item}, ${order.total}). A refund waits until it is delivered.` };
    state.actions.push(`Started a refund on ${orderId}.`);
    return { tool: "start_refund", text: `Refund started on ${orderId}, the ${order.item} (${order.total}). It goes back to the same payment method.` };
  }
  if (wantsOrder) {
    if (!order) return { tool: "check_order", text: "Which order? NL-1042 is delivered, NL-1088 is shipped, NL-1101 is still processing." };
    return { tool: "check_order", text: `${orderId}: ${order.item}, ${order.status}, ${order.total}.` };
  }
  const faq = FAQ.find(item => item.q.some(key => text.includes(key)));
  if (faq) return { tool: "faq", text: faq.a };
  return { tool: "", text: "I can check an order, start a refund, or hand you to a person. An order number looks like NL-1042." };
}

function findDay(text) {
  const value = text.toLowerCase();
  for (const [label, keys] of DAYS) {
    if (keys.some(key => value.includes(key.toLowerCase()))) return label;
  }
  return "";
}

function isYes(text) {
  return /^(yes|yeah|yep|ok|okay|sure|haan|ha)\b/i.test(text) || /^(हाँ|हां|जी|సరే|అవును)/.test(text);
}

function isNo(text) {
  return /^(no|nope|nah)\b/i.test(text) || /^(नहीं|వద్దు|కాదు)/.test(text);
}

function cleanName(text) {
  return text.replace(/^(my name is|i am|i'm|this is|मेरा नाम|मैं|నా పేరు|నేను)\s+/i, "").replace(/[।.!?]+$/, "").trim() || "there";
}

function clinicSay(state, key) {
  const day = state.lang === "hi" ? DAY_HI[state.day] : state.lang === "te" ? DAY_TE[state.day] : state.day;
  const lines = {
    en: {
      askDay: "Which day? Tomorrow, the day after, Monday, or Tuesday.",
      askName: "What name should I put on the booking?",
      confirm: `${day} at 10:00, under ${state.name}. Shall I book it?`,
      done: `Booked. ${state.name}, ${day} at 10:00. Reference S-104.`,
      again: "All right. Which day instead?"
    },
    hi: {
      askDay: "कौन सा दिन? कल, परसों, सोमवार, या मंगलवार।",
      askName: "बुकिंग किस नाम पर करूँ?",
      confirm: `${day} सुबह 10 बजे, ${state.name} के नाम पर। बुक करूँ?`,
      done: `बुक हो गया। ${state.name}, ${day} सुबह 10 बजे। नंबर S-104।`,
      again: "ठीक है। कौन सा दिन चलेगा?"
    },
    te: {
      askDay: "ఏ రోజు? రేపు, ఎల్లుండి, సోమవారం, లేదా మంగళవారం.",
      askName: "బుకింగ్ ఏ పేరు మీద పెట్టాలి?",
      confirm: `${day} ఉదయం 10 గంటలకు, ${state.name} పేరుతో. బుక్ చేయనా?`,
      done: `బుక్ అయింది. ${state.name}, ${day} ఉదయం 10 గంటలకు. నంబర్ S-104.`,
      again: "సరే. ఇంకో రోజు చెప్పండి."
    }
  };
  return { text: lines[state.lang][key] };
}

function clinicTurn(message, state) {
  const text = message.trim();
  if (state.step === "done") {
    state.step = "day";
    state.day = "";
    state.name = "";
  }
  if (state.step === "day") {
    const day = findDay(text);
    if (!day) return clinicSay(state, "askDay");
    state.day = day;
    state.step = "name";
    return clinicSay(state, "askName");
  }
  if (state.step === "name") {
    state.name = cleanName(text);
    state.step = "confirm";
    return clinicSay(state, "confirm");
  }
  if (isYes(text)) {
    state.step = "done";
    return clinicSay(state, "done");
  }
  if (isNo(text)) {
    state.step = "day";
    state.day = "";
    return clinicSay(state, "again");
  }
  return clinicSay(state, "confirm");
}

const ASSIST_SAMPLE = [
  "Customer: I was charged twice on my bill and this is the third time I have asked.",
  "Agent: I can look at the charge.",
  "Customer: Just get me a real person. This is useless."
].join("\n");

const REPLIES = {
  Refund: "I can start the refund from this chat. I need the order number, then I will confirm the amount before it goes back.",
  Password: "I can send a reset to the address on the account. I will not ask for the password.",
  Appointment: "I can book or move the visit. Which day works?",
  Billing: "I can see a duplicate charge in what you described. I will open the bill and confirm the two amounts.",
  "Order status": "I can check the order from here. Share the order number and I will read the status back.",
  Other: "I have the thread. Tell me the one thing you want done and I will stay on that."
};

const FACTS = [
  { keys: ["containment", "telecom", "portal"], a: "On a US telecom portal, containment moved from about 40% to 57% in 3 months, about 5 to 7 points on each intent." },
  { keys: ["worked", "employer", "employers", "career", "experience", "company"], a: "Accenture, Hyderabad, 2021 to now. Infosys, Hyderabad and Chennai, 2016 to 2021. Servion, Chennai, 2014 to 2016." },
  { keys: ["accenture", "efficiency"], a: "At Accenture in Hyderabad since 2021: Senior Analyst, then MC Delivery Senior Analyst, now Specialist and Team Lead. Delivery efficiency reached 78%." },
  { keys: ["infosys", "connect"], a: "Infosys, Hyderabad and Chennai, 2016 to 2021: Amazon Connect, Lex, and Cisco UCCE. CSAT was 82% across 27 or more BAU products." },
  { keys: ["servion", "launch", "majid", "futtaim", "dubai", "uae"], a: "Servion Global Solutions, Chennai, 2014 to 2016: self-service IVR, including skill-based routing for a national 4G launch. The Majid Al Futtaim project in Dubai was Servion work, and the onsite client appreciation came from that engagement." },
  { keys: ["webex", "healthcare", "onboard"], a: "More than 300 Cisco Webex Contact Center agents for a US healthcare client, across regions, skill groups, and departments, went live with their data kept, at 95% satisfaction." },
  { keys: ["media", "agentic", "subflow"], a: "For a US media partner, deterministic IVR and chat subflows were rebuilt as agentic flows. Dependencies on carried-forward state fell 36%." },
  { keys: ["language", "languages", "hindi", "telugu", "tamil"], a: "Languages: English, Hindi, Telugu, and Tamil." },
  { keys: ["study", "studied", "education", "degree", "college", "university", "mca"], a: "MCA, ANR College, Acharya Nagarjuna University, Guntur, 2012, 74%." },
  { keys: ["prince", "bootcamp", "swebok", "certificate"], a: "Google FDE Bootcamp 2026. PRINCE2 Foundation and PRINCE2 Practitioner. SWEBOK SDLC, IEEE." },
  { keys: ["hyderabad", "based", "city"], a: "Based in Hyderabad." },
  { keys: ["csat", "million", "handle"], a: "About 3 million chats were read for the intents people use most, then FAQs and training content were improved for CSAT and handle time." },
  { keys: ["report", "ghost", "null"], a: "Containment and CSAT are calculated from portal reports: NULL, Ghost_chat, No intent mapped, agent escalation, and intent volumes, about 38,074 a day." },
  { keys: ["award", "champion", "insta"], a: "Champion of the Quarter at Accenture, more than once. Insta Awards at Infosys, more than once. The onsite client appreciation from Majid Al Futtaim, Dubai, was for the Servion project." },
  { keys: ["dialogflow", "gemini", "playbook", "bigquery", "embedding", "rag", "skill", "skills", "stack", "tools"], a: "The practice is Dialogflow CX, voice IVR, Gemini Playbooks, Agent Assist, RAG, embeddings, vector search, and BigQuery. Teams of 4 to 12, on programmes of about 60K calls a day." },
  { keys: ["strength", "strengths", "weakness", "weaknesses"], a: "The strength is the contact-centre result: containment, conversation design, and taking agents live. The range I keep is that work, from Dialogflow CX and voice IVR through Gemini Playbooks, rather than every technology at once." },
  { keys: ["notice", "joining", "availability", "available"], a: "Timing and a start date are open to the role. LinkedIn, on this page, is the direct way to set that conversation." },
  { keys: ["email", "phone", "mobile"], a: "LinkedIn, on this page, is the direct way to reach me." }
];

const GENERAL = "I build conversational AI for contact centres: virtual agents, voice IVR, and the work that lifts containment and CSAT. Twelve-plus years of that, now as a team lead at Accenture in Hyderabad.";

const TESTS = [
  { q: "I want a refund", intent: "Refund", handoff: false },
  { q: "Where is my order?", intent: "Order status", handoff: false },
  { q: "Talk to an agent about the bill", intent: "Billing", handoff: true },
  { q: "I am locked out", intent: "Password", handoff: false },
  { q: "Reschedule my visit", intent: "Appointment", handoff: false },
  { q: "Cancel my visit, I want a human", intent: "Appointment", handoff: true },
  { q: "You billed me twice, get me a representative", intent: "Billing", handoff: true },
  { q: "The parcel never showed up", intent: "Order status", handoff: false },
  { q: "Give me my money", intent: "Refund", handoff: false },
  { q: "I need a person now", intent: "Other", handoff: true },
  { q: "Can the virtual agent reset my password", intent: "Password", handoff: false }
];

function assist(text) {
  const lines = text.split("\n").map(line => line.trim()).filter(Boolean);
  const chat = readChat(lines.join(" "));
  const next = chat.handoff
    ? "They have asked for a person. Offer the handoff, and read this summary back so the next agent does not start over."
    : REPLIES[chat.intent];
  const summary = [
    "Intent: " + chat.intent + ".",
    chat.handoff ? "They asked for a live agent." : "They have not asked for a live agent.",
    chat.heat ? "Frustration is in the thread." : "No frustration phrase in the thread.",
    lines.length + (lines.length === 1 ? " line." : " lines.")
  ].join(" ");
  return { intent: chat.intent, summary, next, handoff: chat.handoff, heat: chat.heat };
}

function hasKey(question, key) {
  return new RegExp("\\b" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(question);
}

function resumeAnswer(question) {
  const asked = question.toLowerCase();
  let best = null;
  let score = 0;
  for (const fact of FACTS) {
    const hits = fact.keys.filter(key => hasKey(asked, key)).length;
    if (hits > score) {
      score = hits;
      best = fact;
    }
  }
  if (!best) return { found: true, text: GENERAL, source: "From the work" };
  return { found: true, text: best.a, source: "Resume on this page" };
}

function scoreBot(tests) {
  const rows = tests.map(test => {
    const got = readChat(test.q);
    const intentOk = got.intent === test.intent;
    const handoffOk = got.handoff === test.handoff;
    return { q: test.q, intent: test.intent, got: got.intent, intentOk, handoffOk, missed: !intentOk, wrongHandoff: !handoffOk };
  });
  const intentHits = rows.filter(row => row.intentOk).length;
  return {
    rows,
    n: rows.length,
    intentHits,
    missed: rows.filter(row => row.missed).length,
    wrong: rows.filter(row => row.wrongHandoff).length,
    accuracy: rows.length ? Math.round(intentHits / rows.length * 100) : 0
  };
}

function bootProjects() {
  const log = document.getElementById("doctor-log");
  const out = document.getElementById("doctor-out");
  if (!log || !out) return;

  const paintDoctor = () => {
    const report = analyse(log.value.split("\n"));
    if (!report.chats) {
      out.innerHTML = "<p class=\"demo-note\">Paste one chat per line, or load the sample.</p>";
      return;
    }
    const journeys = report.fix.length ? report.fix : report.journeys.slice(0, 3);
    out.innerHTML =
      `<p class="fix-line">Fix these ${journeys.length} journeys → estimated +${report.points}% containment.</p>` +
      `<ol class="fix-list">${journeys.map(item => `<li><b>${esc(item.intent)}</b> · ${item.handoff} handoffs · ${item.heat} frustration signal${item.heat === 1 ? "" : "s"} · ${item.n} chats</li>`).join("")}</ol>` +
      `<p class="demo-note">${report.chats} chats · ${report.handoffs} asked for a person · ${report.heat} frustration signals. The estimate keeps half of those top handoffs in self-service. These lines are a sample, or whatever you paste. The telecom case is the measured result, about 40% to 57%.</p>`;
  };

  log.value = SAMPLE.join("\n");
  document.getElementById("doctor-sample").onclick = () => {
    log.value = SAMPLE.join("\n");
    paintDoctor();
  };
  document.getElementById("doctor-run").onclick = paintDoctor;
  paintDoctor();

  const storeLog = document.getElementById("store-log");
  const storeState = { lastId: "", actions: [] };
  const addStore = (who, text, tool) => {
    const bubble = document.createElement("div");
    bubble.className = "bubble" + (who === "me" ? " me" : "");
    bubble.innerHTML = (tool ? `<span class="tool">${esc(tool)}</span>` : "") + esc(text);
    storeLog.appendChild(bubble);
    storeLog.scrollTop = storeLog.scrollHeight;
  };
  const askStore = (text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    addStore("me", trimmed);
    const answer = storeReply(trimmed, storeState);
    addStore("bot", answer.text, answer.tool);
  };
  addStore("bot", "Northline is a made-up shop. I can check an order, start a refund, or hand you to a person.");
  document.getElementById("store-form").onsubmit = (event) => {
    event.preventDefault();
    const box = document.getElementById("store-text");
    askStore(box.value);
    box.value = "";
  };
  document.getElementById("store-chips").onclick = (event) => {
    const chip = event.target.closest("button");
    if (chip) askStore(chip.dataset.ask);
  };

  const clinicLog = document.getElementById("clinic-log");
  const clinicNote = document.getElementById("clinic-note");
  const clinicState = { lang: "en", step: "day", day: "", name: "" };
  const greet = {
    en: "Sable Clinic, a made-up desk. I can book a visit in English, Hindi, or Telugu. Which day works?",
    hi: "सेबल क्लिनिक, एक बनाई हुई डेस्क। मैं हिन्दी में विज़िट बुक कर सकती हूँ। कौन सा दिन चलेगा?",
    te: "సేబుల్ క్లినిక్, ఒక నమూనా డెస్క్. నేను తెలుగులో విజిట్ బుక్ చేయగలను. ఏ రోజు కావాలి?"
  };
  const addClinic = (who, text) => {
    const bubble = document.createElement("div");
    bubble.className = "bubble" + (who === "me" ? " me" : "");
    bubble.textContent = text;
    clinicLog.appendChild(bubble);
    clinicLog.scrollTop = clinicLog.scrollHeight;
  };
  const speak = (text) => {
    if (!window.speechSynthesis) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = clinicState.lang === "hi" ? "hi-IN" : clinicState.lang === "te" ? "te-IN" : "en-IN";
    const voices = speechSynthesis.getVoices();
    const voice = voices.find(item => item.lang.replace("_", "-").toLowerCase() === utterance.lang.toLowerCase())
      || voices.find(item => item.lang.toLowerCase().startsWith(clinicState.lang));
    if (voice) utterance.voice = voice;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
  };
  const setLang = (lang) => {
    clinicState.lang = lang;
    clinicState.step = "day";
    clinicState.day = "";
    clinicState.name = "";
    document.querySelectorAll(".lang-row button").forEach(button => {
      button.setAttribute("aria-pressed", button.dataset.lang === lang ? "true" : "false");
    });
    clinicLog.innerHTML = "";
    addClinic("bot", greet[lang]);
  };
  const askClinic = (text, fromMic) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    addClinic("me", trimmed);
    const answer = clinicTurn(trimmed, clinicState);
    addClinic("bot", answer.text);
    if (fromMic) speak(answer.text);
  };
  document.getElementById("clinic-langs").onclick = (event) => {
    const button = event.target.closest("button");
    if (button) setLang(button.dataset.lang);
  };
  document.getElementById("clinic-form").onsubmit = (event) => {
    event.preventDefault();
    const box = document.getElementById("clinic-text");
    askClinic(box.value, false);
    box.value = "";
  };
  document.getElementById("clinic-mic").onclick = () => {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) {
      clinicNote.textContent = "This browser has no speech recognition. Type the day instead.";
      return;
    }
    const rec = new Rec();
    rec.lang = clinicState.lang === "hi" ? "hi-IN" : clinicState.lang === "te" ? "te-IN" : "en-IN";
    rec.onresult = (event) => {
      clinicNote.textContent = "";
      askClinic(event.results[0][0].transcript, true);
    };
    rec.onerror = () => {
      clinicNote.textContent = "The mic did not catch that. Type it instead.";
    };
    clinicNote.textContent = "Listening…";
    rec.start();
  };
  if (window.speechSynthesis) speechSynthesis.getVoices();
  setLang("en");

  const assistLog = document.getElementById("assist-log");
  const assistOut = document.getElementById("assist-out");
  if (assistLog && assistOut) {
    const paintAssist = () => {
      const read = assist(assistLog.value);
      if (!assistLog.value.trim()) {
        assistOut.innerHTML = "<p class=\"demo-note\">Paste a thread, or load the sample.</p>";
        return;
      }
      assistOut.innerHTML =
        `<p class="fix-line">Intent · ${esc(read.intent)}</p>` +
        `<p><b>Summary.</b> ${esc(read.summary)}</p>` +
        `<p><b>Next reply.</b> ${esc(read.next)}</p>`;
    };
    assistLog.value = ASSIST_SAMPLE;
    document.getElementById("assist-sample").onclick = () => {
      assistLog.value = ASSIST_SAMPLE;
      paintAssist();
    };
    document.getElementById("assist-run").onclick = paintAssist;
    paintAssist();
  }

  const resumeLog = document.getElementById("resume-log");
  if (resumeLog) {
    const addResume = (who, text, source) => {
      const bubble = document.createElement("div");
      bubble.className = "bubble" + (who === "me" ? " me" : "");
      bubble.innerHTML = (source ? `<span class="tool">${esc(source)}</span>` : "") + esc(text);
      resumeLog.appendChild(bubble);
      resumeLog.scrollTop = resumeLog.scrollHeight;
    };
    const askResume = (text) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      addResume("me", trimmed);
      const answer = resumeAnswer(trimmed);
      addResume("bot", answer.text, answer.found ? answer.source : "No source");
    };
    addResume("bot", "Ask about the work. I will answer from the resume, and keep a general question in the same voice.");
    document.getElementById("resume-form").onsubmit = (event) => {
      event.preventDefault();
      const box = document.getElementById("resume-text");
      askResume(box.value);
      box.value = "";
    };
    document.getElementById("resume-chips").onclick = (event) => {
      const chip = event.target.closest("button");
      if (chip) askResume(chip.dataset.ask);
    };
  }

  const scoreOut = document.getElementById("score-out");
  if (scoreOut) {
    const card = scoreBot(TESTS);
    scoreOut.innerHTML =
      `<p class="fix-line">${card.accuracy}% intent accuracy · ${card.wrong} wrong handoff · ${card.missed} missed</p>` +
      `<ol class="fix-list">${card.rows.map(row => {
        const mark = row.intentOk && row.handoffOk ? "Pass" : row.wrongHandoff && row.intentOk ? "Wrong handoff" : "Miss";
        return `<li><b>${mark}</b> · ${esc(row.q)} · expected ${esc(row.intent)}, got ${esc(row.got)}</li>`;
      }).join("")}</ol>` +
      `<p class="demo-note">${card.n} questions. A miss is a paraphrase this read does not catch. A wrong handoff is a live-agent flag the test did not want.</p>`;
  }
}

function esc(value) {
  return String(value).replace(/[&<>]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[char]));
}

if (typeof window === "undefined") {
  const report = analyse(SAMPLE);
  if (report.fix.length !== 3) throw new Error("expected 3 journeys");
  if (report.points < 1) throw new Error("expected a containment estimate");
  if (report.fix[0].intent !== "Order status") throw new Error("order status should lead");
  const refund = storeReply("Refund order NL-1042", { lastId: "", actions: [] });
  if (refund.tool !== "start_refund" || !/NL-1042/.test(refund.text)) throw new Error("refund");
  const early = storeReply("Refund NL-1088", { lastId: "", actions: [] });
  if (!/delivered/.test(early.text)) throw new Error("shipped refund");
  const hand = storeReply("I need a person", { lastId: "NL-1042", actions: ["Started a refund on NL-1042."] });
  if (hand.tool !== "handover" || !/summary/.test(hand.text)) throw new Error("handover");
  const hi = { lang: "hi", step: "day", day: "", name: "" };
  clinicTurn("कल", hi);
  clinicTurn("नासरीन", hi);
  const booked = clinicTurn("हाँ", hi);
  if (hi.step !== "done" || !/S-104/.test(booked.text)) throw new Error("hindi booking");
  const te = { lang: "te", step: "day", day: "", name: "" };
  clinicTurn("రేపు", te);
  clinicTurn("నస్రీన్", te);
  const teBooked = clinicTurn("సరే", te);
  if (!/S-104/.test(teBooked.text)) throw new Error("telugu booking");
  const en = { lang: "en", step: "day", day: "", name: "" };
  clinicTurn("tomorrow", en);
  clinicTurn("My name is Nasreen", en);
  const enBooked = clinicTurn("yes", en);
  if (en.name !== "Nasreen" || !/S-104/.test(enBooked.text)) throw new Error("english booking");
  const assistRead = assist(ASSIST_SAMPLE);
  if (assistRead.intent !== "Billing" || !assistRead.handoff || !/handoff/.test(assistRead.next)) throw new Error("assist");
  const study = resumeAnswer("Where did you study?");
  if (!study.found || !/MCA/.test(study.text)) throw new Error("study");
  const job = resumeAnswer("Where have you worked?");
  if (!/Accenture/.test(job.text) || !/Infosys/.test(job.text)) throw new Error("career");
  const skills = resumeAnswer("what are the main skills");
  if (!/Dialogflow CX/.test(skills.text)) throw new Error("skills");
  const both = resumeAnswer("what are the strengths and weakness");
  if (!/strength is/.test(both.text)) throw new Error("strengths");
  const notice = resumeAnswer("What is your notice period?");
  if (/not in the resume|not published/.test(notice.text) || !/Timing/.test(notice.text)) throw new Error("notice");
  const phone = resumeAnswer("What is your phone number?");
  if (!/LinkedIn/.test(phone.text) || /not published/.test(phone.text)) throw new Error("phone");
  const colour = resumeAnswer("What is your favourite colour?");
  if (/not in the resume/.test(colour.text) || !/contact centres/.test(colour.text)) throw new Error("general");
  const card = scoreBot(TESTS);
  if (card.missed < 1 || card.wrong < 1 || card.accuracy >= 100) throw new Error("scorecard");
  if (!card.rows[0].intentOk) throw new Error("refund test");
  console.log("projects ok +" + report.points + " score " + card.accuracy + "% misses " + card.missed);
} else {
  bootProjects();
}
