/** Counted by the piece: a request asks for whole ones (the API holds the same rule). Weights and volumes may have decimals. */
const WHOLE_UNIT = /^(pcs?|pieces?|packs?|packets?|box(es)?|bottles?|cans?|sachets?|rolls?|sets?|trays?|bags?|bundles?|cups?|units?|jars?|tubs?|cartons?|cases?|pairs?|sleeves?|reams?|sacks?|loaves|loaf)$/i;
export const isWholeUnit = (unit) => WHOLE_UNIT.test(String(unit ?? '').trim());
