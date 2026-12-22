/** Emojis proposés hors ligne : aucun service externe n’est interrogé, le rendu vient des polices du poste. */
export const emojiGroups: { label: string; emojis: readonly (readonly [emoji: string, label: string])[] }[] = [
  { label: 'Visages', emojis: [
    ['😀', 'Sourire'], ['😄', 'Grand sourire'], ['😂', 'Rire aux larmes'], ['😉', 'Clin d’œil'], ['😍', 'Yeux en cœur'], ['😎', 'Lunettes de soleil'],
    ['🤔', 'Réflexion'], ['😮', 'Surprise'], ['😴', 'Sommeil'], ['😕', 'Perplexe'], ['😢', 'Tristesse'], ['😡', 'Colère'],
    ['🤯', 'Tête qui explose'], ['🥳', 'Fête'], ['🤩', 'Émerveillé'], ['😅', 'Sueur froide'], ['🙃', 'Tête à l’envers'], ['😇', 'Ange'],
  ] },
  { label: 'Gestes', emojis: [
    ['👍', 'Pouce levé'], ['👎', 'Pouce baissé'], ['👏', 'Applaudissements'], ['🙌', 'Mains levées'], ['🙏', 'Merci'], ['💪', 'Force'],
    ['👋', 'Salut'], ['✌️', 'Victoire'], ['👌', 'Parfait'], ['🤝', 'Accord'], ['👀', 'Regard'], ['👉', 'Pointer à droite'],
  ] },
  { label: 'Symboles', emojis: [
    ['❤️', 'Cœur'], ['💡', 'Idée'], ['✅', 'Validé'], ['❌', 'Refusé'], ['❓', 'Question'], ['❗', 'Important'],
    ['⚠️', 'Attention'], ['⭐', 'Étoile'], ['🔥', 'Feu'], ['⚡', 'Éclair'], ['💯', 'Cent sur cent'], ['🎯', 'Cible'],
    ['🚩', 'Drapeau rouge'], ['📌', 'Épingle'], ['🔒', 'Verrou'], ['♻️', 'Recyclage'], ['➕', 'Plus'], ['⏳', 'Sablier'],
  ] },
  { label: 'Travail', emojis: [
    ['🚀', 'Fusée'], ['📈', 'Hausse'], ['📉', 'Baisse'], ['📊', 'Graphique'], ['📅', 'Calendrier'], ['📝', 'Mémo'],
    ['📎', 'Trombone'], ['📣', 'Mégaphone'], ['💬', 'Bulle de dialogue'], ['📧', 'Courriel'], ['📞', 'Téléphone'], ['💻', 'Ordinateur'],
    ['🔍', 'Loupe'], ['🔧', 'Clé à molette'], ['⚙️', 'Engrenage'], ['🧩', 'Pièce de puzzle'], ['🏆', 'Trophée'], ['💰', 'Argent'],
    ['🎁', 'Cadeau'], ['🎉', 'Confettis'], ['📦', 'Colis'], ['🗂️', 'Dossiers'], ['🧪', 'Expérience'], ['🛠️', 'Outils'],
  ] },
  { label: 'Nature et lieux', emojis: [
    ['🌱', 'Pousse'], ['🌳', 'Arbre'], ['🌍', 'Monde'], ['☀️', 'Soleil'], ['🌧️', 'Pluie'], ['🌈', 'Arc-en-ciel'],
    ['🏠', 'Maison'], ['🏢', 'Bureau'], ['🏭', 'Usine'], ['🚗', 'Voiture'], ['✈️', 'Avion'], ['🚲', 'Vélo'],
    ['☕', 'Café'], ['🍕', 'Pizza'], ['🍎', 'Pomme'], ['🐛', 'Bogue'], ['🐘', 'Éléphant'], ['🦉', 'Hibou'],
  ] },
];

const emojiFonts = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

/** Image PNG de l’emoji : tous les participants voient le même dessin, quel que soit leur système. */
export function emojiImage(emoji: string) {
  const side = 144;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.font = `${Math.round(side * 0.8)}px ${emojiFonts}`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = context.measureText(emoji);
  context.fillText(emoji, side / 2, (side + ascent - descent) / 2);
  return canvas.toDataURL('image/png');
}
