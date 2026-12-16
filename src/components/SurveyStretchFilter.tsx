// A non-linear stretch for sky-survey cutouts, shared by every preview through
// `filter: url(#survey-stretch)`. Downsampled DSS2 plates average faint stars into the
// background, so open clusters come out nearly black; a gamma curve lifts faint signal
// much more than bright, which a linear brightness or contrast change cannot do.
export function SurveyStretchFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
      <filter id="survey-stretch" colorInterpolationFilters="sRGB">
        {/* Set the black point first, so the curve lifts stars and not the sky background. */}
        <feComponentTransfer>
          <feFuncR type="linear" slope="1.07" intercept="-0.06" />
          <feFuncG type="linear" slope="1.07" intercept="-0.06" />
          <feFuncB type="linear" slope="1.07" intercept="-0.06" />
        </feComponentTransfer>
        <feComponentTransfer>
          <feFuncR type="gamma" amplitude="1.1" exponent="0.6" offset="0" />
          <feFuncG type="gamma" amplitude="1.1" exponent="0.6" offset="0" />
          <feFuncB type="gamma" amplitude="1.1" exponent="0.6" offset="0" />
        </feComponentTransfer>
      </filter>
    </svg>
  );
}
