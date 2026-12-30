import BrandImage from './BrandImage';

// Only the shape of the file counts, because the tray icon gives the color.
const BrandGlyph = ({ svg }: { svg: string }) => (
  <>
    <mask id='glyph' style={{ maskType: 'alpha' }}>
      <BrandImage svg={svg} width={512} height={512} />
    </mask>
    <rect width='512' height='512' mask='url(#glyph)' />
  </>
);

export default BrandGlyph;
