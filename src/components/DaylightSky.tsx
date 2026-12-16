export function DaylightSky() {
  return (
    <svg
      className="daylight-sky"
      viewBox="0 0 1000 500"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <g className="daylight-orbits">
        <circle cx="804" cy="230" r="120" />
        <circle cx="804" cy="230" r="166" strokeDasharray="3 9" />
        <ellipse cx="804" cy="230" rx="205" ry="73" transform="rotate(-27 804 230)" />
        <ellipse cx="804" cy="230" rx="175" ry="104" transform="rotate(26 804 230)" />
      </g>
      <circle className="daylight-halo" cx="804" cy="230" r="40" />
      <circle className="daylight-core" cx="804" cy="230" r="22" />
      <path className="daylight-rays" d="M804 194v-9m0 90v-9m-36-36h-9m90 0h-9m-61-25-6-6m62 62-6-6m-50 0-6 6m62-62-6 6" />
      <g className="daylight-planets">
        <circle cx="671" cy="306" r="5" />
        <circle cx="916" cy="178" r="4" />
        <circle cx="770" cy="67" r="3" />
      </g>
      <g className="daylight-constellations">
        <path d="M49 88 100 118 151 82 206 130 254 110M110 358l56-40 45 24 56-55 49 25" />
        <circle cx="49" cy="88" r="2" /><circle cx="100" cy="118" r="2.5" />
        <circle cx="151" cy="82" r="2" /><circle cx="206" cy="130" r="3" />
        <circle cx="254" cy="110" r="2" /><circle cx="110" cy="358" r="2" />
        <circle cx="166" cy="318" r="2.5" /><circle cx="211" cy="342" r="2" />
        <circle cx="267" cy="287" r="3" /><circle cx="316" cy="312" r="2" />
      </g>
      <g className="daylight-sparkles">
        <path d="M365 84v12m-6-6h12M445 249v10m-5-5h10M560 400v12m-6-6h12M936 389v10m-5-5h10" />
        <circle cx="327" cy="182" r="2" /><circle cx="511" cy="115" r="2" />
        <circle cx="615" cy="348" r="2" /><circle cx="940" cy="86" r="2" />
      </g>
      <g className="daylight-comet">
        <path d="m391 375-35 16m28-8-20 9" />
        <circle cx="393" cy="374" r="3" />
      </g>
    </svg>
  );
}
