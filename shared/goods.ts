/**
 * Everyday words that say what a product is. Used to tell a product name from a brand on a packet, and to
 * suggest a category. It is only ever a suggestion: the person saving the product sees it and can change it.
 */
const WORDS: readonly (readonly [string, string])[] = [
  // Order matters: the first match wins, so specific goods come before the words they contain.
  ['baby', 'diapers?|napp(?:y|ies)|baby|infant'],
  ['cleaning', 'soap powder|washing|detergent|dish ?wash|bleach|toilet cleaner|floor cleaner|surf|vim|harpic|lysol|sunlight|laundry|garbage bags?|mosquito'],
  ['personal', 'shampoo|conditioner|toothpaste|tooth ?brush|soap|deodorant|hand ?wash|face ?wash|body lotion|razors?|sanitary|tissues?|toilet paper'],
  ['medicine', 'paracetamol|panadol|tablets?|capsules?|syrup \\d+ ?ml|ointment|bandages?|plasters?|vitamins?|samahan|siddhalepa|balm'],
  ['frozen', 'frozen|ice cream|sausages?|nuggets?|meatballs?'],
  ['snacks', 'biscuits?|cookies?|cream crackers?|crackers?|chips|chocolates?|toffees?|cakes?|wafers?|murukku|mixture|peanuts?|cashews?|sweets|jujubes?'],
  ['beverages', 'king coconut|tea|coffee|juice|cordial|soda|cola|water|malt|nestomalt|milo|horlicks|drinks?|nectar'],
  ['spices', '(?:cooking|coconut|vegetable|sunflower|olive|palm) oil|coconut (?:milk|treacle|vinegar)'],
  ['vegetables', 'green chill(?:i|ies|y)|coconuts?'],
  ['spices', 'chilli|chili|pepper|turmeric|curry powder|cinnamon|cardamom|cloves|cumin|coriander|mustard|salt|sauce|ketchup|vinegar|goraka|garlic paste|jam|treacle|honey|maldive fish|soup'],
  ['bakery', 'bread|buns?|rolls?|rusks?|roast paan|pastry|pastries'],
  ['dairy', 'milk|yoghurts?|yogurts?|curd|cheese|butter|margarine|eggs?|cream|ghee'],
  ['meat', 'chicken|beef|pork|mutton|fish|tuna|sprats?|halmasso|prawns?|salmon|mackerel|dry fish|ham|bacon'],
  ['grains', 'rice|samba|nadu|basmati|dhal|dahl|dal|lentils?|flour|noodles?|pasta|spaghetti|macaroni|oats|cereals?|corn ?flakes|chickpeas?|kadala|green gram|mung|cowpea|kurakkan|semolina|rulang|sugar|string hoppers?|papadams?|soya meat|soya'],
  ['fruits', 'bananas?|apples?|mangoe?s?|papaya|papaw|pineapple|oranges?|grapes?|avocados?|watermelon|guava|limes?|lemons?|rambutan|mangosteen|dates|raisins'],
  ['vegetables', 'vegetables?|carrots?|beans|potato(?:es)?|onions?|garlic|ginger|tomato(?:es)?|cabbage|leeks|beetroot|pumpkin|brinjals?|okra|ladies fingers?|gotukola|mukunuwenna|kankun|cucumbers?|radish|capsicums?|manioc|spinach|jackfruit'],
];
const RULES = WORDS.map(([key, words]) => [key, new RegExp(`\\b(?:${words})\\b`, 'i')] as const);

/** The key of a default category, or null when nothing in the text is recognised. */
export function guessCategory(text: string): string | null {
  for (const [key, rule] of RULES) if (rule.test(text)) return key;
  return null;
}

/** True when the text says what the product is, for example "Full cream milk powder", unlike a brand name. */
export const saysWhatItIs = (text: string): boolean => guessCategory(text) !== null;

const letters = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
/** "Milk Powder 400 g" and "milk powder 400g" are the same product; so is a name that is still being typed. */
export function looksLikeSame(typed: string, known: string): boolean {
  const [a, b] = [letters(typed), letters(known)];
  return a.length >= 3 && b.length >= 3 && (b.includes(a) || a.startsWith(b));
}
