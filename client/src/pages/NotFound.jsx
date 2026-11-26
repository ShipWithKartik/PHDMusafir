import { Link } from 'react-router-dom';
import { FiCompass, FiHome } from 'react-icons/fi';

/** Shown for any URL that does not match a route (previously a blank page). */
export default function NotFound() {
  return (
    <section
      aria-labelledby="nf-title"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '1rem',
        padding: '120px 1.5rem 4rem',
        textAlign: 'center',
        background: 'linear-gradient(160deg, #2A483E 0%, #1F2F2A 100%)',
        color: '#fff',
      }}
    >
      <p style={{ fontFamily: 'var(--font-sans)', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.3em', textTransform: 'uppercase', color: '#D4CDBC', margin: 0 }}>
        Error 404
      </p>
      <h1 id="nf-title" style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(2rem, 6vw, 3.5rem)', margin: 0 }}>
        This road doesn&apos;t lead anywhere
      </h1>
      <p style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', color: 'rgba(255,255,255,0.8)', maxWidth: 460, margin: 0, lineHeight: 1.6 }}>
        The page you were looking for has moved, was removed, or never existed.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center', marginTop: '0.75rem' }}>
        <Link to="/" style={btn(true)}><FiHome /> Back to home</Link>
        <Link to="/discover" style={btn(false)}><FiCompass /> Discover stories</Link>
      </div>
    </section>
  );
}

const btn = (primary) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.5rem',
  padding: '0.8rem 1.6rem',
  borderRadius: 12,
  fontFamily: 'var(--font-sans)',
  fontWeight: 600,
  fontSize: '0.92rem',
  textDecoration: 'none',
  color: primary ? '#1F2F2A' : '#fff',
  background: primary ? '#D4CDBC' : 'rgba(255,255,255,0.1)',
  border: primary ? 'none' : '1px solid rgba(255,255,255,0.3)',
});
