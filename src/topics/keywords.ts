// Palabras clave de cada tema (decisión 0057), por TF-IDF de clase: las
// palabras que más se repiten en los chats del tema y poco en los demás.
// Sirven para mostrar de qué va un tema y como pista para nombrarlo.

const STOPWORDS = new Set(
  `a al algo algun alguna algunas alguno algunos ante antes aqui asi aun aunque bien cada casi como con contra cual cuales cuando de del desde donde dos e el ella ellas ello ellos en entre era eran eres es esa esas ese eso esos esta estaba estado estan estar estas este esto estos fue fueron ha haber habia hace hacer hacia han hasta hay he la las le les lo los mas me mi mis mucho muy nada ni no nos nosotros o otra otras otro otros para pero poco por porque pue puede pueden pues que quien se sea ser si sin sobre solo son su sus tal tambien te tengo tiene tienen todo todos tu tus un una uno unos y ya yo vos sos tenes podes queres hola gracias dale bueno bien quiero necesito hacer ahora asi entonces mismo cosa cosas forma vez veces
  the a an and or but if then of to in on at for with from by as is are was were be been being it its this that these those there here what which who how why when where can could should would will shall do does did done have has had not no yes you your i me my we our they them their he she his her so just also than too very into out up down over about all any some more most other such only own same each few both after before again once
  titulo respuesta resumen pegado query instruct identify main topic conversation claude chat`
    .split(/\s+/)
    .filter(Boolean),
);

/** Minúsculas, sin acentos, palabras de 3 letras o más (o como c# y c++) que no sean solo números. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9ñ+#]+/)
    .filter((w) => (w.length >= 3 || /[+#]/.test(w)) && !/^\d+$/.test(w) && !STOPWORDS.has(w));
}

/**
 * Las `top` palabras de cada tema. `texts[i]` es el texto del chat i y
 * `labels[i]` su tema; el título cuenta triple, porque resume el chat.
 */
export function topicKeywords(docs: { title: string; text: string }[], labels: readonly number[], k: number, top = 6): string[][] {
  const counts = Array.from({ length: k }, () => new Map<string, number>());
  const totals = new Array<number>(k).fill(0);
  docs.forEach((doc, i) => {
    const map = counts[labels[i]!]!;
    // Cada palabra suma una vez por chat (más el título): un chat que repite una palabra 50 veces no se adueña del tema.
    const seen = new Set(words(doc.text));
    for (const w of words(doc.title)) map.set(w, (map.get(w) ?? 0) + 2);
    for (const w of seen) map.set(w, (map.get(w) ?? 0) + 1);
    totals[labels[i]!]! += seen.size;
  });
  const across = new Map<string, number>();
  for (const map of counts) for (const [w, c] of map) across.set(w, (across.get(w) ?? 0) + c);
  const average = totals.reduce((a, b) => a + b, 0) / k;
  return counts.map((map, t) => {
    // Una palabra de un solo chat no describe un tema (salvo que el tema tenga uno solo).
    const minimum = docs.filter((_, i) => labels[i] === t).length > 1 ? 2 : 1;
    return [...map]
      .filter(([, c]) => c >= minimum)
      .map(([w, c]) => [w, (c / (totals[t] || 1)) * Math.log(1 + average / across.get(w)!)] as const)
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
      .slice(0, top)
      .map(([w]) => w);
  });
}
