window.QG = window.QG || {};
window.QGadd = (game, cat, list) => { const g = (QG[game] = QG[game] || {}); g[cat] = (g[cat] || []).concat(list); };
