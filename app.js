/* Saqib AI File Vault — browser client. Only the Supabase publishable key belongs here. */
const SUPABASE_URL = "https://nacdzczanvltakytnuhq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_0NZDUQw7xmfqaX225DQfrQ_s0tdK341";
const BUCKET = "vault-files";
const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_TEXT_CHARS = 500000;
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const $ = (id) => document.getElementById(id);
const authCard = $("authCard");
const vault = $("vault");
const connection = $("connection");

function message(id, text, isError = false) {
  const el = $(id); el.textContent = text; el.style.color = isError ? "#ff9aab" : "#8fc1ff";
}
function toast(text) {
  const el = $("toast"); el.textContent = text; el.style.display = "block";
  window.clearTimeout(toast.timer); toast.timer = window.setTimeout(() => el.style.display = "none", 2600);
}
function safeName(name) { return String(name).replace(/[\\/]/g, "_").replace(/[\u0000-\u001f]/g, "_"); }
function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}
function showUser(user) {
  const signedIn = !!user;
  authCard.hidden = signedIn;
  vault.hidden = !signedIn;
  if (user) { $("userEmail").textContent = user.email || "Signed in"; loadFiles(); }
}
async function signIn() {
  const email = $("email").value.trim(), password = $("password").value;
  if (!email || !password) return message("authMessage", "Email aur password enter karein.", true);
  $("signIn").disabled = $("signUp").disabled = true;
  const { error } = await client.auth.signInWithPassword({ email, password });
  $("signIn").disabled = $("signUp").disabled = false;
  message("authMessage", error ? error.message : "Signed in.");
}
async function signUp() {
  const email = $("email").value.trim(), password = $("password").value;
  if (!email || password.length < 6) return message("authMessage", "Valid email aur kam az kam 6 characters ka password dein.", true);
  $("signIn").disabled = $("signUp").disabled = true;
  const { data, error } = await client.auth.signUp({ email, password });
  $("signIn").disabled = $("signUp").disabled = false;
  if (error) return message("authMessage", error.message, true);
  message("authMessage", data.session ? "Account created aur signed in." : "Account ban gaya. Email confirmation required ho to inbox check karein.");
  if (data.session) showUser(data.user);
}
let tesseractLoader;
async function loadTesseract() {
  if (window.Tesseract) return window.Tesseract;
  if (!tesseractLoader) {
    tesseractLoader = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error("OCR engine load nahi hua."));
      script.onerror = () => reject(new Error("OCR library download nahi ho saki. Internet connection check karein."));
      document.head.appendChild(script);
    });
  }
  return tesseractLoader;
}
async function prepareOcrImages(file) {
  let bitmap = null;
  let imageElement = null;
  let objectUrl = "";
  try {
    // Android WebView/browser builds sometimes fail to decode valid JPEGs with createImageBitmap.
    // Fall back to the HTMLImageElement decoder before declaring the file unreadable.
    try {
      bitmap = await createImageBitmap(file);
    } catch (bitmapError) {
      objectUrl = URL.createObjectURL(file);
      imageElement = new Image();
      imageElement.decoding = "async";
      imageElement.src = objectUrl;
      if (typeof imageElement.decode === "function") {
        await imageElement.decode();
      } else {
        await new Promise((resolve, reject) => {
          imageElement.onload = resolve;
          imageElement.onerror = () => reject(new Error("Browser image decoder bhi file nahi parh saka."));
        });
      }
    }
    const source = bitmap || imageElement;
    const sourceWidth = source.width || source.naturalWidth;
    const sourceHeight = source.height || source.naturalHeight;
    if (!sourceWidth || !sourceHeight) throw new Error("Image dimensions read nahi ho sakin.");
    const scale = Math.min(2, 2800 / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const base = document.createElement("canvas");
    base.width = width; base.height = height;
    const ctx = base.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Image processing canvas available nahi hai.");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    const data = pixels.data;
    const histogram = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) {
      const gray = Math.round(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
      data[i] = data[i + 1] = data[i + 2] = gray;
      histogram[gray]++;
    }
    const total = width * height;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * histogram[i];
    let sumB = 0, weightB = 0, maxVariance = 0, threshold = 165;
    for (let i = 0; i < 256; i++) {
      weightB += histogram[i];
      if (!weightB) continue;
      const weightF = total - weightB;
      if (!weightF) break;
      sumB += i * histogram[i];
      const meanB = sumB / weightB, meanF = (sum - sumB) / weightF;
      const variance = weightB * weightF * (meanB - meanF) ** 2;
      if (variance > maxVariance) { maxVariance = variance; threshold = i; }
    }
    for (let i = 0; i < data.length; i += 4) {
      const enhanced = Math.max(0, Math.min(255, (data[i] - 128) * 1.35 + 128));
      data[i] = data[i + 1] = data[i + 2] = enhanced;
    }
    ctx.putImageData(pixels, 0, 0);
    const binary = document.createElement("canvas");
    binary.width = width; binary.height = height;
    const bctx = binary.getContext("2d", { willReadFrequently: true });
    if (!bctx) throw new Error("Binary image canvas available nahi hai.");
    const binaryPixels = bctx.createImageData(width, height);
    for (let i = 0; i < data.length; i += 4) {
      const value = data[i] > threshold ? 255 : 0;
      binaryPixels.data[i] = binaryPixels.data[i + 1] = binaryPixels.data[i + 2] = value;
      binaryPixels.data[i + 3] = 255;
    }
    bctx.putImageData(binaryPixels, 0, 0);
    return [base, binary];
  } catch (error) {
    throw new Error("Image decode/process fail hua: " + (error?.message || String(error)));
  } finally {
    if (bitmap) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
async function createVaultOcrWorker(Tesseract) {
  try {
    return await Tesseract.createWorker("eng+urd");
  } catch (bilingualError) {
    // Urdu traineddata can fail to download on some mobile networks/WebViews.
    // Keep OCR usable for English rather than failing the whole image/PDF.
    try {
      return await Tesseract.createWorker("eng");
    } catch (englishError) {
      throw new Error("OCR language data load nahi hua. Urdu/English worker errors: " +
        (bilingualError?.message || String(bilingualError)) + " | " +
        (englishError?.message || String(englishError)));
    }
  }
}

async function extractImageText(file, sharedWorker = null) {
  const Tesseract = await loadTesseract();
  let worker = sharedWorker;
  const ownsWorker = !sharedWorker;
  const failures = [];
  try {
    if (!worker) worker = await createVaultOcrWorker(Tesseract);
    const candidates = [file];

    // Android WebView may reject the original JPEG; try enhanced browser-decoded canvases too.
    try {
      const prepared = await prepareOcrImages(file);
      candidates.push(...prepared);
    } catch (error) {
      failures.push("image preprocessing: " + (error?.message || String(error)));
    }

    const recognizeCandidates = async (activeWorker) => {
      let best = { text: "", confidence: -1 };
      let decoded = false;
      for (const candidate of candidates) {
        for (const pageMode of ["6", "11"]) {
          try {
            await activeWorker.setParameters({
              tessedit_pageseg_mode: pageMode,
              preserve_interword_spaces: "1",
              user_defined_dpi: "300"
            });
            const result = await activeWorker.recognize(candidate, { rotateAuto: true });
            decoded = true;
            const text = String(result.data.text || "").trim();
            const confidence = Number(result.data.confidence || 0);
            if (text && (confidence > best.confidence ||
              (confidence === best.confidence && text.length > best.text.length))) {
              best = { text, confidence };
            }
          } catch (error) {
            failures.push("PSM " + pageMode + ": " + (error?.message || String(error)));
          }
        }
      }
      return { best, decoded };
    };

    let result = await recognizeCandidates(worker);
    // If the Urdu+English worker loaded but could not decode this browser's image,
    // retry once with the smaller English model before reporting a failure.
    if (!result.decoded && ownsWorker) {
      await worker.terminate();
      worker = await Tesseract.createWorker("eng");
      result = await recognizeCandidates(worker);
    }
    if (result.decoded) return result.best.text.slice(0, MAX_TEXT_CHARS);
    throw new Error("Tesseract image decode fail: " + failures.slice(-6).join(" | "));
  } catch (error) {
    throw new Error("Image OCR fail hua: " + (error.message || "unknown error"));
  } finally {
    if (ownsWorker && worker) await worker.terminate();
  }
}
let pdfJsLoader;
async function loadPdfJs() {
  if (!pdfJsLoader) {
    pdfJsLoader = import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs")
      .then((pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
        return pdfjs;
      })
      .catch((error) => { pdfJsLoader = null; throw error; });
  }
  return pdfJsLoader;
}
async function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PDF page image convert nahi ho saki.")), "image/png");
  });
}
async function extractPdfText(file) {
  const pdfjs = await loadPdfJs();
  let document;
  let ocrWorker;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const task = pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true });
    document = await task.promise;
    if (document.numPages > 100) throw new Error("PDF mein 100 se zyada pages hain. Filhal 100 pages tak indexing supported hai.");
    const pages = [];
    let total = 0;
    let ocrPages = 0;
    let skippedOcrPages = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      let pageText = "";
      try {
        const content = await page.getTextContent();
        pageText = content.items
          .filter(item => typeof item.str === "string")
          .map(item => item.str + (item.hasEOL ? "\n" : " "))
          .join("")
          .trim();

        // Scanned pages usually have no selectable text. Render those pages and OCR them.
        if (pageText.replace(/\s/g, "").length < 25) {
          if (ocrPages < 40) {
            if (!ocrWorker) {
              const Tesseract = await loadTesseract();
              ocrWorker = await createVaultOcrWorker(Tesseract);
            }
            const baseViewport = page.getViewport({ scale: 1 });
            const scale = Math.min(2.2, 2400 / Math.max(baseViewport.width, baseViewport.height));
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.ceil(viewport.width));
            canvas.height = Math.max(1, Math.ceil(viewport.height));
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (!context) throw new Error("PDF OCR canvas initialize nahi hua.");
            await page.render({ canvasContext: context, viewport }).promise;
            const blob = await canvasToPngBlob(canvas);
            const recognized = await extractImageText(blob, ocrWorker);
            if (recognized) pageText = "[OCR text]\n" + recognized;
            canvas.width = 0;
            canvas.height = 0;
            ocrPages++;
          } else {
            skippedOcrPages++;
          }
        }
      } finally {
        page.cleanup();
      }

      if (pageText) {
        const part = "\n===== PDF Page " + pageNumber + " =====\n" + pageText;
        const remaining = MAX_TEXT_CHARS - total;
        if (remaining > 0) {
          pages.push(part.slice(0, remaining));
          total += Math.min(part.length, remaining);
        }
      }
      if (total >= MAX_TEXT_CHARS) break;
    }
    let result = pages.join("\n").slice(0, MAX_TEXT_CHARS).trim();
    if (skippedOcrPages) result += "\n[Note: OCR limit ki wajah se " + skippedOcrPages + " scanned pages process nahi ho sakin.]";
    if (ocrPages) result = "[PDF OCR pages processed: " + ocrPages + "]\n" + result;
    return result;
  } catch (error) {
    throw new Error("PDF text/OCR extraction fail hua: " + (error.message || "unknown error"));
  } finally {
    if (ocrWorker) await ocrWorker.terminate();
    if (document) await document.destroy();
  }
}
let lastIndexError = "";
let lastIndexWarning = "";
async function indexVaultPath(path, quiet = false, sourceFile = null) {
  lastIndexError = "";
  lastIndexWarning = "";
  try {
    const isImage = /\.(jpe?g|png|webp|bmp|gif)$/i.test(path);
    const isPdf = /\.pdf$/i.test(path);
    let ocrText, pdfText, ocrFailed = false;
    if (isImage || isPdf) {
      let source = sourceFile;
      if (!source) {
        const { data, error } = await client.storage.from(BUCKET).download(path);
        if (error || !data) throw new Error("Private file download nahi ho saki: " + (error?.message || "unknown error"));
        source = data;
      }
      if (isImage) {
        if (!quiet) toast("Image OCR chal raha hai; thora waqt lag sakta hai…");
        try {
          ocrText = await extractImageText(source);
        } catch (ocrError) {
          // Keep the image discoverable if a mobile browser cannot decode it for OCR.
          ocrFailed = true;
          ocrText = "";
          lastIndexWarning = "Image upload ho gayi, lekin device OCR is photo ko read nahi kar saka. Original photo private Vault mein safe hai aur ChatGPT handoff mein visual inspection link diya jayega.";
        }
      } else {
        if (!quiet) toast("PDF text extract ho raha hai…");
        pdfText = await extractPdfText(source);
      }
    }
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token) throw new Error("Session expire ho gaya. Dobara sign in karein.");
    const body = { path };
    if (isImage) { body.ocrText = ocrText; body.ocrFailed = ocrFailed; }
    if (isPdf) body.pdfText = pdfText;
    const response = await fetch(SUPABASE_URL + "/functions/v1/vault-index", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + session.access_token,
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "AI indexing failed.");
    if (payload.mode === "ocr-fallback") {
      lastIndexWarning = payload.note || lastIndexWarning;
      if (!quiet) toast(lastIndexWarning);
    } else if (!quiet) {
      toast(isImage ? "Image OCR index ready: " + payload.extractedCharacters + " characters" : isPdf ? "PDF index ready: " + payload.extractedCharacters + " characters" : "AI index ready: " + payload.fileName + " (" + payload.extractedCharacters + " characters)");
    }
    return true;
  } catch (error) {
    lastIndexError = error?.message || String(error) || "Unknown indexing error";
    if (!quiet) toast(lastIndexError);
    return false;
  }
}

async function uploadFiles() {
  const user = (await client.auth.getUser()).data.user;
  if (!user) return showUser(null);
  const files = Array.from($("files").files || []);
  if (!files.length) return message("uploadMessage", "Pehle files select karein.", true);
  $("upload").disabled = true;
  let done = 0;
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) { message("uploadMessage", file.name + " 12 MB se bari hai; upload/index nahi ho sakti."); continue; }
    const path = user.id + "/" + crypto.randomUUID() + "-" + safeName(file.name);
    const { error } = await client.storage.from(BUCKET).upload(path, file, { cacheControl: "3600", upsert: false, contentType: file.type || "application/octet-stream" });
    if (error) { message("uploadMessage", file.name + ": " + error.message, true); }
    else {
      done++;
      const indexed = await indexVaultPath(path, true, file);
      message("uploadMessage", done + " file(s) upload ho gayi." + (indexed ? (lastIndexWarning ? " File AI Vault mein listed hai; OCR warning: " + lastIndexWarning : " AI index bhi ready hai.") : " AI indexing fail: " + lastIndexError + " — Saved files se dobara try karein."), !indexed || !!lastIndexWarning);
    }
  }
  $("files").value = "";
  $("upload").disabled = false;
  await loadFiles();
}

async function createChatGPTTextLink(path, displayName, button) {
  button.disabled = true;
  const oldLabel = button.textContent;
  button.textContent = "Preparing…";
  try {
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token) throw new Error("Session expire ho gaya. Dobara sign in karein.");

    const endpoint = SUPABASE_URL + "/functions/v1/vault-ai-access?name=" + encodeURIComponent(displayName);
    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        "Authorization": "Bearer " + session.access_token,
        "apikey": SUPABASE_PUBLISHABLE_KEY
      }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Vault AI text retrieve nahi ho saka.");
    const file = (payload.files || []).find(item => item.name === displayName);
    if (!file || !file.text) throw new Error("Is file ka AI index nahi mila. Pehle 'Index for ChatGPT' chalayein.");
    
    const header = [
      "SAQIB AI FILE VAULT — TEMPORARY CHATGPT TEXT ACCESS",
      "File: " + file.name,
      "MIME: " + (file.mimeType || "unknown"),
      "Size: " + (file.size || 0) + " bytes",
      "Indexed: " + (file.extractedAt || "unknown"),
      "Text truncated: " + (file.truncated ? "YES (20,000-character limit)" : "NO"),
      "This is extracted/indexed text, not the original binary file.",
      "Original file URL (private signed link, expires in 10 minutes): " + (file.originalFileUrl || "Unavailable"),
      "For photos or visual details, inspect the original file URL when accessible; OCR text alone may not describe the image.",
      "----------------------------------------",
      ""
    ].join("\n");
    const blob = new Blob([header, file.text], { type: "text/plain;charset=utf-8" });
    const sharePath = path.split("/")[0] + "/chatgpt-share/current.txt";

    // Keep only one active share object per account. Regenerating a link revokes the previous object.
    const { error: removeError } = await client.storage.from(BUCKET).remove([sharePath]);
    if (removeError) throw new Error("Purana temporary link revoke nahi ho saka: " + removeError.message);
    const { error: uploadError } = await client.storage.from(BUCKET).upload(sharePath, blob, {
      cacheControl: "0",
      upsert: false,
      contentType: "text/plain; charset=utf-8"
    });
    if (uploadError) throw new Error("Temporary text share create nahi hua: " + uploadError.message);

    const { data: signed, error: signError } = await client.storage.from(BUCKET).createSignedUrl(sharePath, 10 * 60, { download: "saqib-vault-" + displayName.replace(/[^a-z0-9._-]/gi, "_") + ".txt" });
    if (signError) {
      await client.storage.from(BUCKET).remove([sharePath]);
      throw new Error(signError.message);
    }
    try {
      await navigator.clipboard.writeText(signed.signedUrl);
      toast("10-minute ChatGPT text link copied. ChatGPT mein paste karein.");
    } catch {
      window.prompt("10-minute ChatGPT text link:", signed.signedUrl);
    }
    if (file.truncated) toast("Note: index text 20,000 characters tak truncated hai.");
  } catch (error) {
    toast(error.message || "ChatGPT link create nahi ho saka.");
  } finally {
    button.disabled = false;
    button.textContent = oldLabel;
  }
}

async function loadFiles() {
  const user = (await client.auth.getUser()).data.user;
  if (!user) return;
  const host = $("fileList"); host.textContent = "Loading files…";
  const { data, error } = await client.storage.from(BUCKET).list(user.id, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
  if (error) { host.textContent = error.message; return; }
  const files = (data || []).filter(item => item.name && item.id);
  if (!files.length) { host.textContent = "Abhi koi file upload nahi hui."; return; }
  host.replaceChildren();
  for (const item of files) {
    const path = user.id + "/" + item.name;
    const row = document.createElement("div"); row.className = "fileItem";
    const info = document.createElement("div");
    const name = document.createElement("div"); name.className = "fileName"; name.textContent = item.name.replace(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}-/i, "");
    const meta = document.createElement("div"); meta.className = "fileMeta"; meta.textContent = formatSize(item.metadata?.size || 0) + " • " + new Date(item.created_at || Date.now()).toLocaleString();
    info.append(name, meta);
    const actions = document.createElement("div"); actions.className = "fileActions";
    const indexBtn = document.createElement("button"); indexBtn.textContent = "Index for ChatGPT"; indexBtn.className = "secondary";
    indexBtn.addEventListener("click", async () => {
      indexBtn.disabled = true; indexBtn.textContent = "Indexing…";
      const ok = await indexVaultPath(path);
      indexBtn.disabled = false; indexBtn.textContent = ok ? "Re-index for ChatGPT" : "Retry AI index";
    });
    actions.append(indexBtn);
    const link = document.createElement("button"); link.textContent = "Create link";
    link.addEventListener("click", async () => {
      link.disabled = true;
      const { data: signed, error: signError } = await client.storage.from(BUCKET).createSignedUrl(path, 24 * 60 * 60, { download: true });
      link.disabled = false;
      if (signError) return toast(signError.message);
      const relayUrl = "https://nacdzczanvltakytnuhq.supabase.co/functions/v1/vault-download?url=" + encodeURIComponent(signed.signedUrl);
      try { await navigator.clipboard.writeText(relayUrl); toast("24-hour Vault relay link copied. ChatGPT mein paste kar dein."); }
      catch { window.prompt("Temporary Vault relay link (24 hours):", relayUrl); }
    });
    if (/\.zip$/i.test(name.textContent)) {
      const inspect = document.createElement("button");
      inspect.textContent = "Inspect ZIP";
      inspect.className = "secondary";
      inspect.addEventListener("click", async () => {
        const tab = window.open("about:blank", "_blank");
        if (!tab) return toast("Popup block ho gaya. Browser mein popups allow karein.");
        inspect.disabled = true;
        const { data: signed, error: signError } = await client.storage.from(BUCKET).createSignedUrl(path, 5 * 60);
        inspect.disabled = false;
        if (signError) { tab.close(); return toast(signError.message); }
        const inspectUrl = SUPABASE_URL + "/functions/v1/vault-inspect?url=" + encodeURIComponent(signed.signedUrl);
        tab.location.href = inspectUrl;
      });
      actions.append(inspect);
    }
    const del = document.createElement("button"); del.textContent = "Delete"; del.className = "danger";
    del.addEventListener("click", async () => {
      if (!window.confirm("Is file ko permanently delete karna hai?")) return;
      del.disabled = true;
      const { error: delError } = await client.storage.from(BUCKET).remove([path]);
      if (delError) { del.disabled = false; toast(delError.message); } else { toast("File deleted."); loadFiles(); }
    });

    const chatText = document.createElement("button");
    chatText.textContent = "Copy ChatGPT text link";
    chatText.className = "secondary";
    chatText.addEventListener("click", () => createChatGPTTextLink(path, name.textContent, chatText));

    actions.append(chatText, link, del); row.append(info, actions); host.append(row);
  }
}
async function searchVaultFiles() {
  const query = $("searchQuery").value.trim();
  const results = $("searchResults");
  if (query.length < 2) { results.textContent = "Kam az kam 2 characters enter karein."; return; }
  results.textContent = "Searching your private Vault…";
  $("searchFiles").disabled = true;
  try {
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token) { results.textContent = "Session expire ho gaya. Dobara sign in karein."; return; }
    const endpoint = SUPABASE_URL + "/functions/v1/vault-search?q=" + encodeURIComponent(query);
    const response = await fetch(endpoint, {
      method: "GET",
      headers: { "Authorization": "Bearer " + session.access_token, "apikey": SUPABASE_PUBLISHABLE_KEY }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Search failed.");
    results.replaceChildren();
    if (!payload.files?.length) { results.textContent = "Is naam ki koi file nahi mili."; return; }
    for (const file of payload.files) {
      const row = document.createElement("div"); row.className = "fileItem";
      const info = document.createElement("div");
      const name = document.createElement("div"); name.className = "fileName"; name.textContent = file.name;
      const meta = document.createElement("div"); meta.className = "fileMeta";
      meta.textContent = formatSize(file.size) + " • Temporary access: 5 minutes";
      info.append(name, meta);
      const link = document.createElement("a");
      link.href = "https://nacdzczanvltakytnuhq.supabase.co/functions/v1/vault-download?url=" + encodeURIComponent(file.signedUrl);
      link.target = "_blank"; link.rel = "noopener noreferrer";
      link.className = "buttonLink"; link.textContent = "Open / Download";
      const copy = document.createElement("button"); copy.className = "secondary small"; copy.textContent = "Copy ChatGPT link";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(link.href);
          toast("Temporary ChatGPT access link copied. Link 5 minutes mein expire hoga.");
        } catch {
          window.prompt("Temporary file access link (5 minutes):", link.href);
        }
      });
      const inspect = document.createElement("a");
      inspect.href = "https://nacdzczanvltakytnuhq.supabase.co/functions/v1/vault-inspect?url=" + encodeURIComponent(file.signedUrl);
      inspect.target = "_blank"; inspect.rel = "noopener noreferrer";
      inspect.className = "buttonLink"; inspect.textContent = "Inspect ZIP";
      const indexBtn = document.createElement("button"); indexBtn.className = "secondary small"; indexBtn.textContent = "Index for ChatGPT";
      indexBtn.addEventListener("click", async () => {
        indexBtn.disabled = true; indexBtn.textContent = "Indexing…";
        const ok = await indexVaultPath(file.path);
        indexBtn.disabled = false; indexBtn.textContent = ok ? "Re-index" : "Retry index";
      });
      const actions = document.createElement("div"); actions.className = "fileActions";
      actions.append(link, inspect, copy, indexBtn);
      row.append(info, actions); results.append(row);
    }
  } catch (error) {
    results.textContent = error.message || "Search failed.";
  } finally {
    $("searchFiles").disabled = false;
  }
}
$("searchFiles").addEventListener("click", searchVaultFiles);
$("searchQuery").addEventListener("keydown", (event) => { if (event.key === "Enter") searchVaultFiles(); });

$("signIn").addEventListener("click", signIn);
$("signUp").addEventListener("click", signUp);
$("upload").addEventListener("click", uploadFiles);
$("refresh").addEventListener("click", loadFiles);
$("signOut").addEventListener("click", async () => { await client.auth.signOut(); showUser(null); });
client.auth.onAuthStateChange((_event, session) => showUser(session?.user || null));
(async () => {
  connection.textContent = "Supabase connected";
  const { data } = await client.auth.getSession();
  showUser(data.session?.user || null);
})();