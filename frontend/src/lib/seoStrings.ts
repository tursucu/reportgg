// Sayfa <head> SEO şablonları — dil başına title/description (op.gg deseni:
// lokalize head + dilsiz canonical). Placeholder'lar tpl() ile dolar:
// {name}=şampiyon, {patch}=yama, {games}=maç sayısı, {wr}=kazanma oranı.
// UI sözlüğünden ayrı tutulur: head metni pazarlama dili ister, kısa kalmalı.

export interface SeoSet {
  build_t: string;
  build_d: string;
  counters_t: string;
  counters_d: string;
  runes_t: string;
  runes_d: string;
  items_t: string;
  items_d: string;
  skills_t: string;
  skills_d: string;
  /** "X vs Y" matchup sayfası — ekstra placeholder: {opp}=rakip. */
  vs_t: string;
  vs_d: string;
  /**
   * Şampiyon leaderboard'ı ({name}=şampiyon, {games}=listelenen oyuncu sayısı).
   * OPSİYONEL: yalnız en+tr dolu, diğer 12 dil İngilizce'ye düşer (toplu çeviri
   * turunda tamamlanır) — eksik anahtar 12 sözlüğü de değiştirmeyi gerektirmesin.
   */
  lb_t?: string;
  lb_d?: string;
  /**
   * Ana sayfa + index sayfaları (champions/tiers/leaderboard). OPSİYONEL:
   * en+tr dolu, diğerleri EN'e düşer. 2026-08-02'de eklendi — ana sayfa
   * yalnız İngilizce, index sayfaları ise yalnız TÜRKÇE sabit başlık
   * taşıyordu (Türkçe aramada Google "bu sayfanın çevirisini yap" öneriyor,
   * İngilizce aramada Türkçe başlık çıkıyordu).
   */
  /** Koridor sayfası ({lane}=Top/Jungle/…, ayrıca {name} {patch} {games} {wr}). */
  lane_t?: string;
  lane_d?: string;
  home_t?: string;
  home_d?: string;
  champs_t?: string;
  champs_d?: string;
  tiers_t?: string;
  tiers_d?: string;
  board_t?: string;
  board_d?: string;
}

const en: SeoSet = {
  build_t: "{name} Build, Runes & Counters — LoL {patch} | report.gg",
  build_d: "Best {name} build for patch {patch}: item order, rune pages, skill order, summoner spells and counters. {wr}% win rate across {games} analyzed matches.",
  counters_t: "{name} Counters — Best Counter Picks vs {name} — LoL {patch} | report.gg",
  counters_d: "{name} counter data for patch {patch}: strongest and weakest matchups, lane counter stats and ban suggestions from {games} analyzed matches.",
  runes_t: "{name} Runes — Highest Win Rate Rune Pages — LoL {patch} | report.gg",
  runes_d: "Best {name} runes for patch {patch}: keystone options, full rune trees, stat shards and per-rune win rates from {games} matches.",
  items_t: "{name} Items — Best Item Build & Order — LoL {patch} | report.gg",
  items_d: "Best {name} items for patch {patch}: starters, core build order, situational items and 4th/5th/6th item options with real purchase timings.",
  skills_t: "{name} Skill Order — Ability Leveling Guide — LoL {patch} | report.gg",
  skills_d: "Best {name} skill order for patch {patch}: level-by-level ability matrix and max order (Q/W/E) with win rates from {games} matches.",
  vs_t: "{name} vs {opp} — Who Wins? Matchup Stats — LoL {patch} | report.gg",
  vs_d: "{name} vs {opp} matchup stats for patch {patch}: {name} wins {wr}% of {games} analyzed games. Lane tips, build and runes for the matchup.",
  lb_t: "Best {name} Players — Ranked Leaderboard | report.gg",
  lb_d: "The top {name} players this season, ranked by games played: win rate, KDA, region and current rank for the {games} highest-volume {name} mains we track.",
  lane_t: "{name} {lane} Build — Runes, Items & Counters — LoL {patch} | report.gg",
  lane_d:
    "Best {name} {lane} build for patch {patch}: {wr}% win rate across {games} ranked {lane} games. Item order, rune pages, skill order, summoner spells and the matchups that beat you in lane.",
  home_t: "LoL {patch} Tier List, Builds & Summoner Stats | report.gg",
  home_d:
    "{games} ranked games analysed on patch {patch}. Search any Riot ID for match history, rank and per-game LP; get champion builds, runes and counters with the sample size shown. Free, no login.",
  champs_t: "LoL {patch} Champion Stats — Win Rate, Pick & Ban Rate | report.gg",
  champs_d:
    "All {champs} champions ranked on patch {patch} from {games} ranked games: win rate, pick rate, ban rate, KDA and worst matchups by lane. Filter by rank, region and role.",
  tiers_t: "LoL {patch} Tier List — Best Champions by Lane | report.gg",
  tiers_d:
    "S to D tier list for patch {patch}, scored from {games} ranked games — win rate weighted by pick rate, off-role picks excluded, sample size printed next to every champion.",
  board_t: "LoL Leaderboard — Challenger & Grandmaster LP Rankings | report.gg",
  board_d:
    "Live ladder across 15 regions: highest-LP Challenger and Grandmaster players with win rates, updated continuously. Every name links to a full profile with match history and champion stats.",
};

export const SEO: Record<string, SeoSet> = {
  en,
  tr: {
    build_t: "{name} Build, Rünler ve Counterlar — LoL {patch} | report.gg",
    build_d: "Yama {patch} için en iyi {name} buildi: eşya sırası, rün dizilimi, yetenek sırası, sihirdar büyüleri ve counterlar. {games} maç analizinde %{wr} kazanma oranı.",
    counters_t: "{name} Counterlar — {name} Karşısına En İyi Seçimler — LoL {patch} | report.gg",
    counters_d: "Yama {patch} {name} counter verisi: en güçlü ve en zayıf eşleşmeler, koridor istatistikleri ve ban önerileri — {games} maç analizinden.",
    runes_t: "{name} Rünleri — En Yüksek Kazanma Oranlı Rün Sayfaları — LoL {patch} | report.gg",
    runes_d: "Yama {patch} için en iyi {name} rünleri: anahtar taşı seçenekleri, tam rün ağacı, stat parçaları ve rün başına kazanma oranları — {games} maçtan.",
    items_t: "{name} Eşyaları — En İyi İtem Build ve Sırası — LoL {patch} | report.gg",
    items_d: "Yama {patch} için en iyi {name} eşyaları: başlangıç, çekirdek build sırası, durumsal itemler ve 4./5./6. eşya seçenekleri — gerçek alım zamanlamalarıyla.",
    skills_t: "{name} Yetenek Sırası — Skill Order Rehberi — LoL {patch} | report.gg",
    skills_d: "Yama {patch} için en iyi {name} yetenek sırası: seviye seviye matris ve max sırası (Q/W/E), {games} maçtan kazanma oranlarıyla.",
    vs_t: "{name} vs {opp} — Kim Kazanır? Eşleşme İstatistikleri — LoL {patch} | report.gg",
    vs_d: "Yama {patch} {name} vs {opp} eşleşmesi: {games} analiz edilen maçta {name} %{wr} kazanıyor. Koridor ipuçları, build ve rünler.",
    lb_t: "En İyi {name} Oyuncuları — Sıralama | report.gg",
    lb_d: "Bu sezon en çok {name} oynayan oyuncular: kazanma oranı, KDA, bölge ve güncel rank — takip ettiğimiz {games} {name} oyuncusu arasından.",
    lane_t: "{name} {lane} Build — Rünler, Eşyalar ve Counterlar — LoL {patch} | report.gg",
    lane_d:
      "{patch} yaması için en iyi {name} {lane} buildi: {games} dereceli {lane} maçında %{wr} kazanma oranı. Eşya sırası, rün sayfaları, yetenek sırası, sihirdar büyüleri ve koridorda seni yenen eşleşmeler.",
    home_t: "LoL {patch} Tier Listesi, Buildler ve Sihirdar Ara | report.gg",
    home_d:
      "{patch} yamasında {games} dereceli maç analiz edildi. Riot ID ile maç geçmişi, rank ve maç başına LP; şampiyon buildleri, rünler ve counterlar — her sayının yanında örneklem yazılı. Ücretsiz, üyeliksiz.",
    champs_t: "LoL {patch} Şampiyon İstatistikleri — Winrate, Pick, Ban | report.gg",
    champs_d:
      "{patch} yamasında {games} dereceli maçtan {champs} şampiyonun tamamı: kazanma oranı, seçilme, banlanma, KDA ve koridor koridor en kötü eşleşmeler. Rank, bölge ve role göre filtrele.",
    tiers_t: "LoL {patch} Tier Listesi — Koridora Göre En İyi Şampiyonlar | report.gg",
    tiers_d:
      "{patch} yaması için S'den D'ye tier listesi, {games} dereceli maçtan puanlandı — kazanma oranı seçilme oranıyla ağırlıklı, rol dışı seçimler elendi, her şampiyonun yanında örneklem yazılı.",
    board_t: "LoL Liderlik Tablosu — Challenger ve Grandmaster LP Sıralaması | report.gg",
    board_d:
      "15 bölgede canlı ladder: en yüksek LP'li Challenger ve Grandmaster oyuncuları, kazanma oranlarıyla ve sürekli güncel. Her isim maç geçmişi ve şampiyon istatistikleriyle tam profile bağlı.",
  },
  ko: {
    build_t: "{name} 빌드, 룬, 카운터 — LoL {patch} | report.gg",
    build_d: "패치 {patch} 최고 승률 {name} 빌드: 아이템 순서, 룬 페이지, 스킬 순서, 소환사 주문과 카운터. 분석된 {games} 게임에서 승률 {wr}%.",
    counters_t: "{name} 카운터 — {name} 상대 최고의 카운터픽 — LoL {patch} | report.gg",
    counters_d: "패치 {patch} {name} 카운터 데이터: 가장 강한/약한 매치업, 라인 상대 통계와 밴 추천 — {games} 게임 분석.",
    runes_t: "{name} 룬 — 최고 승률 룬 페이지 — LoL {patch} | report.gg",
    runes_d: "패치 {patch} 최고의 {name} 룬: 핵심 룬 선택지, 전체 룬 트리, 스탯 파편과 룬별 승률 — {games} 게임 기준.",
    items_t: "{name} 아이템 — 최고의 아이템 빌드와 순서 — LoL {patch} | report.gg",
    items_d: "패치 {patch} 최고의 {name} 아이템: 시작 아이템, 코어 빌드 순서, 상황별 아이템과 4/5/6번째 아이템 — 실제 구매 타이밍 포함.",
    skills_t: "{name} 스킬 순서 — 스킬 마스터 가이드 — LoL {patch} | report.gg",
    skills_d: "패치 {patch} 최고의 {name} 스킬 순서: 레벨별 스킬 매트릭스와 선마 순서(Q/W/E), {games} 게임 승률 기준.",
    vs_t: "{name} vs {opp} — 상대 전적과 매치업 통계 — LoL {patch} | report.gg",
    vs_d: "패치 {patch} {name} vs {opp} 매치업: 분석된 {games} 게임에서 {name} 승률 {wr}%. 라인전 팁, 빌드와 룬.",
  },
  ja: {
    build_t: "{name} ビルド・ルーン・カウンター — LoL {patch} | report.gg",
    build_d: "パッチ{patch}の最強{name}ビルド:アイテム順、ルーン、スキルオーダー、サモナースペル、カウンター。{games}試合の分析で勝率{wr}%。",
    counters_t: "{name} カウンター — {name}に強いチャンピオン — LoL {patch} | report.gg",
    counters_d: "パッチ{patch}の{name}カウンターデータ:有利・不利マッチアップ、レーン統計、バン推奨 — {games}試合の分析から。",
    runes_t: "{name} ルーン — 最高勝率のルーンページ — LoL {patch} | report.gg",
    runes_d: "パッチ{patch}の最強{name}ルーン:キーストーン候補、フルルーンツリー、スタットシャード、ルーン別勝率 — {games}試合基準。",
    items_t: "{name} アイテム — 最強ビルドと購入順 — LoL {patch} | report.gg",
    items_d: "パッチ{patch}の最強{name}アイテム:スターター、コアビルド順、状況別アイテム、4/5/6番目の選択肢 — 実際の購入タイミング付き。",
    skills_t: "{name} スキルオーダー — スキル上げガイド — LoL {patch} | report.gg",
    skills_d: "パッチ{patch}の最適な{name}スキルオーダー:レベル別マトリクスと優先順(Q/W/E)、{games}試合の勝率データ。",
    vs_t: "{name} vs {opp} — どちらが勝つ?マッチアップ統計 — LoL {patch} | report.gg",
    vs_d: "パッチ{patch}の{name} vs {opp}:分析済み{games}試合で{name}の勝率{wr}%。レーン戦のコツ、ビルドとルーン。",
  },
  de: {
    build_t: "{name} Build, Runen & Konter — LoL {patch} | report.gg",
    build_d: "Bestes {name} Build für Patch {patch}: Item-Reihenfolge, Runen, Skill-Reihenfolge, Beschwörerzauber und Konter. {wr}% Siegesrate aus {games} analysierten Spielen.",
    counters_t: "{name} Konter — Beste Counter-Picks gegen {name} — LoL {patch} | report.gg",
    counters_d: "{name} Konter-Daten für Patch {patch}: stärkste und schwächste Matchups, Lane-Statistiken und Bann-Empfehlungen aus {games} Spielen.",
    runes_t: "{name} Runen — Runenseiten mit höchster Siegesrate — LoL {patch} | report.gg",
    runes_d: "Beste {name} Runen für Patch {patch}: Schlüsselsteine, vollständige Runenbäume, Fragmente und Siegesraten pro Rune aus {games} Spielen.",
    items_t: "{name} Items — Bestes Item-Build & Reihenfolge — LoL {patch} | report.gg",
    items_d: "Beste {name} Items für Patch {patch}: Start-Items, Core-Build-Reihenfolge, situative Items und 4./5./6. Item-Optionen mit echten Kaufzeiten.",
    skills_t: "{name} Skill-Reihenfolge — Leitfaden — LoL {patch} | report.gg",
    skills_d: "Beste {name} Skill-Reihenfolge für Patch {patch}: Level-Matrix und Max-Reihenfolge (Q/W/E) mit Siegesraten aus {games} Spielen.",
    vs_t: "{name} vs {opp} — Wer gewinnt? Matchup-Statistiken — LoL {patch} | report.gg",
    vs_d: "{name} vs {opp} Matchup für Patch {patch}: {name} gewinnt {wr}% von {games} analysierten Spielen. Lane-Tipps, Build und Runen.",
  },
  fr: {
    build_t: "{name} Build, Runes et Counters — LoL {patch} | report.gg",
    build_d: "Meilleur build {name} pour le patch {patch} : ordre des objets, runes, ordre des compétences, sorts d'invocateur et counters. {wr}% de victoires sur {games} parties analysées.",
    counters_t: "{name} Counters — Meilleurs counter picks contre {name} — LoL {patch} | report.gg",
    counters_d: "Données de counter {name} pour le patch {patch} : meilleurs et pires matchups, statistiques de lane et suggestions de ban issues de {games} parties.",
    runes_t: "{name} Runes — Pages de runes au meilleur taux de victoire — LoL {patch} | report.gg",
    runes_d: "Meilleures runes {name} pour le patch {patch} : runes fondamentales, arbres complets, fragments et taux de victoire par rune sur {games} parties.",
    items_t: "{name} Objets — Meilleur build d'objets — LoL {patch} | report.gg",
    items_d: "Meilleurs objets {name} pour le patch {patch} : objets de départ, ordre du build, objets situationnels et options 4e/5e/6e objet avec timings réels.",
    skills_t: "{name} Ordre des compétences — Guide — LoL {patch} | report.gg",
    skills_d: "Meilleur ordre de compétences {name} pour le patch {patch} : matrice niveau par niveau et ordre de max (A/Z/E) avec taux de victoire sur {games} parties.",
    vs_t: "{name} vs {opp} — Qui gagne ? Statistiques du matchup — LoL {patch} | report.gg",
    vs_d: "Matchup {name} vs {opp} pour le patch {patch} : {name} gagne {wr}% de {games} parties analysées. Conseils de lane, build et runes.",
  },
  es: {
    build_t: "{name} Build, Runas y Counters — LoL {patch} | report.gg",
    build_d: "Mejor build de {name} para el parche {patch}: orden de objetos, runas, orden de habilidades, hechizos de invocador y counters. {wr}% de victorias en {games} partidas analizadas.",
    counters_t: "{name} Counters — Mejores counter picks contra {name} — LoL {patch} | report.gg",
    counters_d: "Datos de counters de {name} para el parche {patch}: mejores y peores enfrentamientos, estadísticas de línea y sugerencias de baneo de {games} partidas.",
    runes_t: "{name} Runas — Páginas de runas con mayor winrate — LoL {patch} | report.gg",
    runes_d: "Mejores runas de {name} para el parche {patch}: runas clave, árboles completos, fragmentos y winrate por runa en {games} partidas.",
    items_t: "{name} Objetos — Mejor build de objetos — LoL {patch} | report.gg",
    items_d: "Mejores objetos de {name} para el parche {patch}: iniciales, orden del build principal, situacionales y opciones de 4.º/5.º/6.º objeto con tiempos reales de compra.",
    skills_t: "{name} Orden de habilidades — Guía — LoL {patch} | report.gg",
    skills_d: "Mejor orden de habilidades de {name} para el parche {patch}: matriz nivel a nivel y orden de maximización (Q/W/E) con winrate de {games} partidas.",
    vs_t: "{name} vs {opp} — ¿Quién gana? Estadísticas del enfrentamiento — LoL {patch} | report.gg",
    vs_d: "Enfrentamiento {name} vs {opp} en el parche {patch}: {name} gana el {wr}% de {games} partidas analizadas. Consejos de línea, build y runas.",
  },
  it: {
    build_t: "{name} Build, Rune e Counter — LoL {patch} | report.gg",
    build_d: "Migliore build di {name} per la patch {patch}: ordine oggetti, rune, ordine abilità, incantesimi dell'evocatore e counter. {wr}% di vittorie su {games} partite analizzate.",
    counters_t: "{name} Counter — I migliori counter pick contro {name} — LoL {patch} | report.gg",
    counters_d: "Dati counter di {name} per la patch {patch}: matchup migliori e peggiori, statistiche di corsia e ban consigliati da {games} partite.",
    runes_t: "{name} Rune — Pagine rune col miglior winrate — LoL {patch} | report.gg",
    runes_d: "Migliori rune di {name} per la patch {patch}: rune cardine, alberi completi, frammenti e winrate per runa su {games} partite.",
    items_t: "{name} Oggetti — Migliore build di oggetti — LoL {patch} | report.gg",
    items_d: "Migliori oggetti di {name} per la patch {patch}: iniziali, ordine del core build, situazionali e opzioni 4°/5°/6° oggetto con tempi di acquisto reali.",
    skills_t: "{name} Ordine abilità — Guida — LoL {patch} | report.gg",
    skills_d: "Miglior ordine abilità di {name} per la patch {patch}: matrice livello per livello e ordine di max (Q/W/E) con winrate da {games} partite.",
    vs_t: "{name} vs {opp} — Chi vince? Statistiche del matchup — LoL {patch} | report.gg",
    vs_d: "Matchup {name} vs {opp} per la patch {patch}: {name} vince il {wr}% di {games} partite analizzate. Consigli di corsia, build e rune.",
  },
  pt: {
    build_t: "{name} Build, Runas e Counters — LoL {patch} | report.gg",
    build_d: "Melhor build de {name} para o patch {patch}: ordem de itens, runas, ordem de habilidades, feitiços de invocador e counters. {wr}% de vitórias em {games} partidas analisadas.",
    counters_t: "{name} Counters — Melhores counter picks contra {name} — LoL {patch} | report.gg",
    counters_d: "Dados de counter de {name} para o patch {patch}: melhores e piores confrontos, estatísticas de rota e sugestões de banimento de {games} partidas.",
    runes_t: "{name} Runas — Páginas de runas com maior taxa de vitória — LoL {patch} | report.gg",
    runes_d: "Melhores runas de {name} para o patch {patch}: runas principais, árvores completas, fragmentos e taxa de vitória por runa em {games} partidas.",
    items_t: "{name} Itens — Melhor build de itens — LoL {patch} | report.gg",
    items_d: "Melhores itens de {name} para o patch {patch}: iniciais, ordem do build principal, situacionais e opções de 4º/5º/6º item com tempos reais de compra.",
    skills_t: "{name} Ordem de habilidades — Guia — LoL {patch} | report.gg",
    skills_d: "Melhor ordem de habilidades de {name} para o patch {patch}: matriz nível a nível e ordem de maximização (Q/W/E) com taxa de vitória de {games} partidas.",
    vs_t: "{name} vs {opp} — Quem vence? Estatísticas do confronto — LoL {patch} | report.gg",
    vs_d: "Confronto {name} vs {opp} no patch {patch}: {name} vence {wr}% de {games} partidas analisadas. Dicas de rota, build e runas.",
  },
  ru: {
    build_t: "{name} Сборка, Руны и Контрпики — LoL {patch} | report.gg",
    build_d: "Лучшая сборка {name} для патча {patch}: порядок предметов, руны, порядок умений, заклинания призывателя и контрпики. {wr}% побед в {games} проанализированных матчах.",
    counters_t: "{name} Контрпики — Лучшие пики против {name} — LoL {patch} | report.gg",
    counters_d: "Контрпики {name} для патча {patch}: сильнейшие и слабейшие матчапы, статистика линии и рекомендации по банам из {games} матчей.",
    runes_t: "{name} Руны — Страницы рун с лучшим винрейтом — LoL {patch} | report.gg",
    runes_d: "Лучшие руны {name} для патча {patch}: ключевые руны, полные ветки, осколки и винрейт по каждой руне из {games} матчей.",
    items_t: "{name} Предметы — Лучшая сборка предметов — LoL {patch} | report.gg",
    items_d: "Лучшие предметы {name} для патча {patch}: стартовые, порядок ключевой сборки, ситуативные и варианты 4/5/6 предмета с реальным временем покупки.",
    skills_t: "{name} Порядок умений — Гайд по прокачке — LoL {patch} | report.gg",
    skills_d: "Лучший порядок умений {name} для патча {patch}: матрица по уровням и порядок максимизации (Q/W/E) с винрейтом из {games} матчей.",
    vs_t: "{name} против {opp} — Кто побеждает? Статистика матчапа — LoL {patch} | report.gg",
    vs_d: "Матчап {name} против {opp} в патче {patch}: {name} побеждает в {wr}% из {games} проанализированных игр. Советы по линии, сборка и руны.",
  },
  pl: {
    build_t: "{name} Build, Runy i Kontry — LoL {patch} | report.gg",
    build_d: "Najlepszy build {name} na patch {patch}: kolejność przedmiotów, runy, kolejność umiejętności, czary przywoływacza i kontry. {wr}% wygranych w {games} przeanalizowanych grach.",
    counters_t: "{name} Kontry — Najlepsze kontrpicki na {name} — LoL {patch} | report.gg",
    counters_d: "Dane kontr {name} na patch {patch}: najsilniejsze i najsłabsze matchupy, statystyki alei i sugestie banów z {games} gier.",
    runes_t: "{name} Runy — Strony run z najwyższym winrate — LoL {patch} | report.gg",
    runes_d: "Najlepsze runy {name} na patch {patch}: runy kluczowe, pełne drzewka, odłamki i winrate każdej runy z {games} gier.",
    items_t: "{name} Przedmioty — Najlepszy build przedmiotów — LoL {patch} | report.gg",
    items_d: "Najlepsze przedmioty {name} na patch {patch}: startowe, kolejność core buildu, sytuacyjne i opcje 4./5./6. przedmiotu z realnymi czasami zakupu.",
    skills_t: "{name} Kolejność umiejętności — Poradnik — LoL {patch} | report.gg",
    skills_d: "Najlepsza kolejność umiejętności {name} na patch {patch}: macierz poziom po poziomie i kolejność maksowania (Q/W/E) z winrate z {games} gier.",
    vs_t: "{name} vs {opp} — Kto wygrywa? Statystyki matchupu — LoL {patch} | report.gg",
    vs_d: "Matchup {name} vs {opp} na patchu {patch}: {name} wygrywa {wr}% z {games} przeanalizowanych gier. Porady na alei, build i runy.",
  },
  "zh-tw": {
    build_t: "{name} 出裝、符文與剋制 — LoL {patch} | report.gg",
    build_d: "{patch} 版本最強 {name} 出裝:裝備順序、符文配置、技能加點、召喚師技能與剋制。{games} 場分析勝率 {wr}%。",
    counters_t: "{name} 剋制 — 對抗 {name} 的最佳選擇 — LoL {patch} | report.gg",
    counters_d: "{patch} 版本 {name} 剋制數據:最強與最弱對線、對線統計與禁用建議 — 來自 {games} 場分析。",
    runes_t: "{name} 符文 — 最高勝率符文配置 — LoL {patch} | report.gg",
    runes_d: "{patch} 版本最佳 {name} 符文:基石選擇、完整符文樹、屬性碎片與各符文勝率 — 依 {games} 場資料。",
    items_t: "{name} 裝備 — 最佳出裝與順序 — LoL {patch} | report.gg",
    items_d: "{patch} 版本最佳 {name} 裝備:起始裝、核心出裝順序、情境裝與第4/5/6件選擇 — 附真實購買時間。",
    skills_t: "{name} 技能加點 — 加點順序指南 — LoL {patch} | report.gg",
    skills_d: "{patch} 版本最佳 {name} 技能加點:逐等級矩陣與主升順序(Q/W/E),依 {games} 場勝率。",
    vs_t: "{name} vs {opp} — 誰會贏?對線數據 — LoL {patch} | report.gg",
    vs_d: "{patch} 版本 {name} vs {opp} 對線:{games} 場分析中 {name} 勝率 {wr}%。對線技巧、出裝與符文。",
  },
  vi: {
    build_t: "{name} Lên Đồ, Ngọc và Khắc Chế — LoL {patch} | report.gg",
    build_d: "Cách lên đồ {name} tốt nhất bản {patch}: thứ tự trang bị, bảng ngọc, thứ tự kỹ năng, phép bổ trợ và khắc chế. Tỉ lệ thắng {wr}% qua {games} trận.",
    counters_t: "{name} Khắc Chế — Tướng khắc chế {name} tốt nhất — LoL {patch} | report.gg",
    counters_d: "Dữ liệu khắc chế {name} bản {patch}: kèo mạnh nhất và yếu nhất, thống kê đường và gợi ý cấm — từ {games} trận phân tích.",
    runes_t: "{name} Bảng Ngọc — Ngọc tỉ lệ thắng cao nhất — LoL {patch} | report.gg",
    runes_d: "Bảng ngọc {name} tốt nhất bản {patch}: ngọc siêu cấp, cây ngọc đầy đủ, mảnh chỉ số và tỉ lệ thắng từng viên — từ {games} trận.",
    items_t: "{name} Trang Bị — Lên đồ chuẩn nhất — LoL {patch} | report.gg",
    items_d: "Trang bị {name} tốt nhất bản {patch}: đồ khởi đầu, thứ tự đồ cốt lõi, đồ tình huống và lựa chọn món 4/5/6 với thời điểm mua thực tế.",
    skills_t: "{name} Thứ Tự Kỹ Năng — Hướng dẫn nâng kỹ năng — LoL {patch} | report.gg",
    skills_d: "Thứ tự kỹ năng {name} tốt nhất bản {patch}: ma trận từng cấp và thứ tự nâng tối đa (Q/W/E) với tỉ lệ thắng từ {games} trận.",
    vs_t: "{name} vs {opp} — Ai thắng? Thống kê kèo đấu — LoL {patch} | report.gg",
    vs_d: "Kèo {name} vs {opp} bản {patch}: {name} thắng {wr}% trong {games} trận phân tích. Mẹo đi đường, lên đồ và bảng ngọc.",
  },
  th: {
    build_t: "{name} บิลด์ รูน และเคาน์เตอร์ — LoL {patch} | report.gg",
    build_d: "บิลด์ {name} ที่ดีที่สุดแพตช์ {patch}: ลำดับไอเทม รูน ลำดับสกิล เวทซัมมอนเนอร์ และเคาน์เตอร์ อัตราชนะ {wr}% จาก {games} เกมที่วิเคราะห์",
    counters_t: "{name} เคาน์เตอร์ — แชมเปี้ยนที่เคาน์เตอร์ {name} — LoL {patch} | report.gg",
    counters_d: "ข้อมูลเคาน์เตอร์ {name} แพตช์ {patch}: แมตช์อัปที่แข็งแกร่งและอ่อนแอที่สุด สถิติเลน และคำแนะนำแบน จาก {games} เกม",
    runes_t: "{name} รูน — เพจรูนอัตราชนะสูงสุด — LoL {patch} | report.gg",
    runes_d: "รูน {name} ที่ดีที่สุดแพตช์ {patch}: คีย์สโตน ต้นไม้รูนเต็ม เศษค่าสถานะ และอัตราชนะรายรูน จาก {games} เกม",
    items_t: "{name} ไอเทม — บิลด์ไอเทมที่ดีที่สุด — LoL {patch} | report.gg",
    items_d: "ไอเทม {name} ที่ดีที่สุดแพตช์ {patch}: ไอเทมเริ่มต้น ลำดับไอเทมหลัก ไอเทมตามสถานการณ์ และตัวเลือกชิ้นที่ 4/5/6 พร้อมเวลาซื้อจริง",
    skills_t: "{name} ลำดับสกิล — คู่มืออัปสกิล — LoL {patch} | report.gg",
    skills_d: "ลำดับสกิล {name} ที่ดีที่สุดแพตช์ {patch}: เมทริกซ์รายเลเวลและลำดับอัปสูงสุด (Q/W/E) พร้อมอัตราชนะจาก {games} เกม",
    vs_t: "{name} vs {opp} — ใครชนะ? สถิติแมตช์อัป — LoL {patch} | report.gg",
    vs_d: "แมตช์อัป {name} vs {opp} แพตช์ {patch}: {name} ชนะ {wr}% จาก {games} เกมที่วิเคราะห์ เคล็ดลับเลน บิลด์ และรูน",
  },
};

export function seoFor(lang: string): SeoSet {
  const set = SEO[lang] ?? en;
  // Opsiyonel anahtarlar eksikse İngilizce karşılığı kullanılır.
  return { ...set, lb_t: set.lb_t ?? en.lb_t, lb_d: set.lb_d ?? en.lb_d };
}
