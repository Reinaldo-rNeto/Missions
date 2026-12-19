/*
 * Copia os arquivos do app para a pasta www/, que o Capacitor embute no APK.
 * Como usar: npm run www   (o "npm run sync" já chama este passo antes)
 * Perguntas rápidas:
 *  - Por que copiar?  O Capacitor só empacota uma pasta; o projeto fica solto na raiz.
 *  - config.js vai junto?  Sim, o app precisa dele. Use só a chave pública (anon) do Supabase.
 */
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..'), saida = path.join(raiz, 'www');
// Só o que o app usa em tempo de execução (nada de README, prints, scripts, node_modules)
const itens = ['index.html', 'style.css', 'app.js', 'nuvem.js', 'avatar.js', 'avatar3d.js', 'rota.js',
  'config.js', 'sw.js', 'manifest.webmanifest', 'icon.svg', 'vendor', 'modelos'];
// Cópia recursiva manual: fs.cpSync(recursive) encerra o Node sem erro no Node 24 / Windows
function copiar(de, para) {
  if (fs.statSync(de).isDirectory()) {
    fs.mkdirSync(para, { recursive: true });
    for (const f of fs.readdirSync(de)) copiar(path.join(de, f), path.join(para, f));
  } else {
    fs.copyFileSync(de, para);
  }
}
fs.rmSync(saida, { recursive: true, force: true });
fs.mkdirSync(saida);
for (const i of itens) {
  const de = path.join(raiz, i);
  if (!fs.existsSync(de)) { console.error('Faltando: ' + i); process.exit(1); }
  copiar(de, path.join(saida, i));
}
console.log('www/ pronto com ' + itens.length + ' itens');
