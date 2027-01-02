// The brands with their images and colours, in one place for every page that shows a brand.
import dailyDashLogo from '../../assets/dailydash_new.png';
import goDoLogo from '../../assets/godo_new.png';
import kkopiLogo from '../../assets/kkopi_new.png';
import laPastaLogo from '../../assets/lapasta_new.png';

export const BRANDS = {
  dailydash: { label: 'Daily Dash', color: '#0565D6', logo: dailyDashLogo },
  kkopi: { label: 'Kkopi', color: '#F97D1B', logo: kkopiLogo, zoom: 1.45 },
  lapasta: { label: 'La Pasta', color: '#AF2525', logo: laPastaLogo, wide: true },
  godo: { label: 'Godo', color: '#769D32', logo: goDoLogo },
};
export const FALLBACK_BRAND = { label: '', color: '#5b6478', logo: null };
export const brandKey = (value) => String(value || '').toLowerCase().replace(/[^a-z]/g, '');
export const brandOf = (name) => BRANDS[brandKey(name)] ?? FALLBACK_BRAND;
