import { ImageResponse } from 'next/og';
import { socialPreview } from '@/lib/public-discovery';

// A public, fixed illustration: no request input, session, database or remote assets.
export const dynamic = 'force-static';
export const revalidate = 86400;

export function GET() {
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
      justifyContent: 'space-between', background: '#0f0b18', color: '#ffffff', padding: 72 }}>
      <div style={{ display: 'flex', flexDirection: 'column', borderLeft: '8px solid #a855f7', paddingLeft: 32 }}>
        <div style={{ fontSize: 84, fontWeight: 700, letterSpacing: -3, lineHeight: 1.15 }}>Smart Attendance</div>
        <div style={{ fontSize: 36, color: '#d1d5db', marginTop: 30, lineHeight: 1.4 }}>
          Lecture attendance for teachers and students.
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '28px 32px',
        border: '1px solid #644182', borderRadius: 20, background: '#21152f', fontSize: 30 }}>
        <div style={{ display: 'flex', color: '#e9d5ff' }}>Rotating QR attendance</div>
        <div style={{ display: 'flex', color: '#e9d5ff' }}>Teacher reports</div>
        <div style={{ display: 'flex', color: '#e9d5ff' }}>Attendance forecasts</div>
      </div>
    </div>,
    { width: socialPreview.width, height: socialPreview.height, headers: {
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
      'X-Robots-Tag': 'noindex, nofollow',
    } },
  );
}
