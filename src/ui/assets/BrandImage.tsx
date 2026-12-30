type BrandImageProps = {
  svg: string;
  width: number;
  height: number;
  margin?: number;
};

// Embeds the file as an image, so that a size or an id inside it has no effect on the drawing.
const BrandImage = ({ svg, width, height, margin = 0 }: BrandImageProps) => (
  <svg
    width='100%'
    viewBox={`0 0 ${width} ${height}`}
    xmlns='http://www.w3.org/2000/svg'
  >
    <image
      href={`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`}
      x={margin}
      y={margin}
      width={width - 2 * margin}
      height={height - 2 * margin}
    />
  </svg>
);

export default BrandImage;
