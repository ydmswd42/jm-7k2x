/* بنوك الأسئلة الخاصة بكل لعبة: QG[اللعبة][القسم] = [[الصعوبة، السؤال، الجواب، [3 خيارات غلط]], ...] */
window.QG = window.QG || {};
window.QGadd = (game, cat, list) => { (QG[game] = QG[game] || {})[cat] = list; };
