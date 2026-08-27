require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const PDFDocument = require('pdfkit');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const APP_PASSWORD = process.env.APP_PASSWORD || 'changeme';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

app.use(express.json());
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 1000 * 60 * 60 * 12, // 12h
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.TRUST_PROXY === '1'
  }
}));

if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

/* ---------------------------- AUTHENTIFICATION ---------------------------- */
function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  return res.status(401).json({ error: 'Non authentifié.' });
}

app.post('/api/login', (req, res) => {
  const { password, nom } = req.body || {};
  if (typeof password !== 'string' || password.length === 0) {
    return res.status(400).json({ error: 'Mot de passe requis.' });
  }
  if (password !== APP_PASSWORD) {
    return res.status(401).json({ error: 'Mot de passe incorrect.' });
  }
  req.session.authed = true;
  req.session.nom = (nom && String(nom).trim().slice(0, 40)) || 'Utilisateur';
  res.json({ ok: true, nom: req.session.nom });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/session', (req, res) => {
  res.json({ authed: !!(req.session && req.session.authed), nom: req.session ? req.session.nom : null });
});

/* -------------------------------- HELPERS -------------------------------- */
function uid(prefix) {
  return prefix + '_' + crypto.randomBytes(6).toString('hex');
}
function nextTicketNumero() {
  const row = db.prepare(`UPDATE counters SET value = value + 1 WHERE name = 'ticket' RETURNING value`).get();
  return 'BS-' + String(row.value).padStart(5, '0');
}
function serializeArticle(a) {
  return {
    id: a.id, nom: a.nom, prixUnitaire: a.prix_unitaire, quantite: a.quantite,
    seuil: a.seuil, dateAjout: a.date_ajout
  };
}
function serializeSortieSummary(s) {
  const nbLignes = db.prepare(`SELECT COUNT(*) c FROM sortie_lignes WHERE sortie_id = ?`).get(s.id).c;
  return { id: s.id, numero: s.numero, date: s.date, total: s.total, auteur: s.auteur, nbLignes };
}
function serializeSortieFull(s) {
  const lignes = db.prepare(`SELECT * FROM sortie_lignes WHERE sortie_id = ? ORDER BY id`).all(s.id)
    .map(l => ({ articleId: l.article_id, nom: l.nom, prixUnitaire: l.prix_unitaire, quantite: l.quantite, prixGlobal: l.prix_global }));
  return { id: s.id, numero: s.numero, date: s.date, total: s.total, auteur: s.auteur, lignes };
}

/* -------------------------------- ARTICLES -------------------------------- */
app.get('/api/articles', requireAuth, (req, res) => {
  const rows = db.prepare(`SELECT * FROM articles ORDER BY nom COLLATE NOCASE`).all();
  res.json(rows.map(serializeArticle));
});

app.post('/api/articles', requireAuth, (req, res) => {
  const { nom, prixUnitaire, quantite, seuil } = req.body || {};
  const nomClean = (nom || '').toString().trim();
  const prix = Math.round(Number(prixUnitaire));
  const qte = Math.round(Number(quantite));
  const s = Number.isFinite(Number(seuil)) ? Math.max(0, Math.round(Number(seuil))) : 5;

  if (!nomClean) return res.status(400).json({ error: "Le nom de l'article est requis." });
  if (!(prix > 0)) return res.status(400).json({ error: 'Le prix unitaire doit être supérieur à 0.' });
  if (!(qte >= 0)) return res.status(400).json({ error: 'La quantité doit être positive ou nulle.' });

  const existing = db.prepare(`SELECT id FROM articles WHERE nom = ? COLLATE NOCASE`).get(nomClean);
  if (existing) return res.status(409).json({ error: 'Cet article existe déjà. Utilisez le réapprovisionnement.' });

  const id = uid('art');
  db.prepare(`INSERT INTO articles (id, nom, prix_unitaire, quantite, seuil, date_ajout) VALUES (?,?,?,?,?,?)`)
    .run(id, nomClean, prix, qte, s, new Date().toISOString());
  res.status(201).json(serializeArticle(db.prepare(`SELECT * FROM articles WHERE id = ?`).get(id)));
});

app.put('/api/articles/:id', requireAuth, (req, res) => {
  const a = db.prepare(`SELECT * FROM articles WHERE id = ?`).get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Article introuvable.' });

  const { nom, prixUnitaire, quantite, seuil } = req.body || {};
  const nomClean = (nom || '').toString().trim();
  const prix = Math.round(Number(prixUnitaire));
  const qte = Math.round(Number(quantite));
  const s = Number.isFinite(Number(seuil)) ? Math.max(0, Math.round(Number(seuil))) : a.seuil;

  if (!nomClean) return res.status(400).json({ error: "Le nom de l'article est requis." });
  if (!(prix > 0)) return res.status(400).json({ error: 'Le prix unitaire doit être supérieur à 0.' });
  if (!(qte >= 0)) return res.status(400).json({ error: 'La quantité doit être positive ou nulle.' });

  const dup = db.prepare(`SELECT id FROM articles WHERE nom = ? COLLATE NOCASE AND id != ?`).get(nomClean, a.id);
  if (dup) return res.status(409).json({ error: 'Un autre article porte déjà ce nom.' });

  db.prepare(`UPDATE articles SET nom=?, prix_unitaire=?, quantite=?, seuil=? WHERE id=?`)
    .run(nomClean, prix, qte, s, a.id);
  res.json(serializeArticle(db.prepare(`SELECT * FROM articles WHERE id = ?`).get(a.id)));
});

app.post('/api/articles/:id/restock', requireAuth, (req, res) => {
  const a = db.prepare(`SELECT * FROM articles WHERE id = ?`).get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Article introuvable.' });
  const qte = Math.round(Number(req.body?.quantite));
  if (!(qte > 0)) return res.status(400).json({ error: 'Indiquez une quantité positive à ajouter.' });
  db.prepare(`UPDATE articles SET quantite = quantite + ? WHERE id = ?`).run(qte, a.id);
  res.json(serializeArticle(db.prepare(`SELECT * FROM articles WHERE id = ?`).get(a.id)));
});

app.delete('/api/articles/:id', requireAuth, (req, res) => {
  const a = db.prepare(`SELECT * FROM articles WHERE id = ?`).get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Article introuvable.' });
  db.prepare(`DELETE FROM articles WHERE id = ?`).run(a.id);
  res.json({ ok: true });
});

/* --------------------------------- SORTIES -------------------------------- */
app.get('/api/sorties', requireAuth, (req, res) => {
  const rows = db.prepare(`SELECT * FROM sorties ORDER BY date DESC`).all();
  res.json(rows.map(serializeSortieSummary));
});

app.get('/api/sorties/:id', requireAuth, (req, res) => {
  const s = db.prepare(`SELECT * FROM sorties WHERE id = ?`).get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Sortie introuvable.' });
  res.json(serializeSortieFull(s));
});

app.post('/api/sorties', requireAuth, (req, res) => {
  const lignesReq = Array.isArray(req.body?.lignes) ? req.body.lignes : [];
  if (lignesReq.length === 0) return res.status(400).json({ error: 'Le panier de sortie est vide.' });

  const tx = db.transaction(() => {
    const lignes = [];
    for (const l of lignesReq) {
      const a = db.prepare(`SELECT * FROM articles WHERE id = ?`).get(l.articleId);
      const qte = Math.round(Number(l.quantite));
      if (!a) throw { code: 400, msg: 'Un des articles sélectionnés est introuvable.' };
      if (!(qte > 0)) throw { code: 400, msg: `Quantité invalide pour « ${a.nom} ».` };
      if (qte > a.quantite) throw { code: 409, msg: `Stock insuffisant pour « ${a.nom} » (disponible : ${a.quantite}).` };
      lignes.push({ article: a, quantite: qte, prixGlobal: a.prix_unitaire * qte });
    }
    const total = lignes.reduce((s, l) => s + l.prixGlobal, 0);
    const id = uid('sortie');
    const numero = nextTicketNumero();
    const date = new Date().toISOString();
    db.prepare(`INSERT INTO sorties (id, numero, date, total, auteur) VALUES (?,?,?,?,?)`)
      .run(id, numero, date, total, req.session.nom || null);
    const insLigne = db.prepare(`INSERT INTO sortie_lignes (sortie_id, article_id, nom, prix_unitaire, quantite, prix_global) VALUES (?,?,?,?,?,?)`);
    const updStock = db.prepare(`UPDATE articles SET quantite = quantite - ? WHERE id = ?`);
    for (const l of lignes) {
      insLigne.run(id, l.article.id, l.article.nom, l.article.prix_unitaire, l.quantite, l.prixGlobal);
      updStock.run(l.quantite, l.article.id);
    }
    return id;
  });

  try {
    const id = tx();
    const s = db.prepare(`SELECT * FROM sorties WHERE id = ?`).get(id);
    res.status(201).json(serializeSortieFull(s));
  } catch (e) {
    const code = e && e.code ? e.code : 500;
    const msg = e && e.msg ? e.msg : 'Erreur lors de la validation de la sortie.';
    res.status(code).json({ error: msg });
  }
});

/* ------------------------------- TICKET PDF ------------------------------- */
function money(n) {
  return Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ') + ' FCFA';
}
function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

app.get('/api/sorties/:id/ticket.pdf', requireAuth, (req, res) => {
  const s = db.prepare(`SELECT * FROM sorties WHERE id = ?`).get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Sortie introuvable.' });
  const sortie = serializeSortieFull(s);

  const width = 227; // ~80mm
  const height = 170 + sortie.lignes.length * 34;
  const doc = new PDFDocument({ size: [width, height], margin: 14 });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${sortie.numero}.pdf"`);
  doc.pipe(res);

  doc.font('Courier-Bold').fontSize(13).text('BON DE SORTIE', { align: 'center' });
  doc.moveDown(0.3);
  doc.font('Courier').fontSize(8.5).text(sortie.numero, { align: 'center' });
  doc.text(fmtDate(sortie.date), { align: 'center' });
  if (sortie.auteur) doc.text('Opérateur : ' + sortie.auteur, { align: 'center' });
  doc.moveDown(0.5);
  dashedLine(doc);
  doc.moveDown(0.4);

  sortie.lignes.forEach(l => {
    doc.font('Courier-Bold').fontSize(9).text(l.nom, { width: width - 28 });
    doc.font('Courier').fontSize(8.5);
    const left = `  ${l.quantite} x ${money(l.prixUnitaire)}`;
    const right = money(l.prixGlobal);
    const y = doc.y;
    doc.text(left, doc.x, y, { continued: false });
    doc.text(right, width - 14 - doc.widthOfString(right), y);
    doc.moveDown(0.5);
  });

  dashedLine(doc);
  doc.moveDown(0.4);
  doc.font('Courier-Bold').fontSize(11);
  const totalLabel = 'TOTAL';
  const totalVal = money(sortie.total);
  const ty = doc.y;
  doc.text(totalLabel, doc.x, ty);
  doc.text(totalVal, width - 14 - doc.widthOfString(totalVal), ty);
  doc.moveDown(1.2);
  doc.font('Courier').fontSize(7.5).text('Sortie validée — registre de stock', { align: 'center' });

  doc.end();
});

function dashedLine(doc) {
  doc.save();
  doc.dash(2, { space: 2 });
  doc.moveTo(doc.page.margins.left, doc.y)
     .lineTo(doc.page.width - doc.page.margins.right, doc.y)
     .stroke();
  doc.undash();
  doc.restore();
}

/* -------------------------------- STATIQUE -------------------------------- */
app.use('/login.html', express.static(path.join(__dirname, 'public', 'login.html')));
app.get('/', (req, res) => {
  if (!req.session || !req.session.authed) return res.redirect('/login.html');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use((req, res, next) => {
  if (req.path === '/login.html' || req.path.startsWith('/api/')) return next();
  if (!req.session || !req.session.authed) return res.redirect('/login.html');
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`Registre de stock démarré sur http://localhost:${PORT}`);
});
