/**
 * The project's own social profiles. Set the matching VITE_SOCIAL_* variables
 * in client/.env.production to show an icon; links left empty are not shown
 * (previously every icon pointed at a bare facebook.com / amazon.com home page).
 */
export const SOCIAL_LINKS = {
  github: import.meta.env.VITE_SOCIAL_GITHUB || 'https://github.com/ShipWithKartik/PHDMusafir',
  instagram: import.meta.env.VITE_SOCIAL_INSTAGRAM || '',
  youtube: import.meta.env.VITE_SOCIAL_YOUTUBE || '',
  linkedin: import.meta.env.VITE_SOCIAL_LINKEDIN || '',
};
