import type {ReportTemplateType} from '../../api/reports';

export function ReportThumbnail({ template, accent }: { template: ReportTemplateType; accent: string }) {
  return (
    <svg viewBox="0 0 110 130" aria-hidden="true" className="rh-thumbnail">
      <rect x="8" y="3" width="94" height="124" rx="4" fill="#ffffff" stroke="#d8e0e8" />
      <rect x="8" y="3" width="94" height="4" rx="2" fill={accent} />
      <rect x="19" y="15" width="44" height="3" rx="1" fill={accent} />
      <rect x="19" y="23" width="70" height="7" rx="1" fill="#34465a" />
      <rect x="19" y="35" width="47" height="2" rx="1" fill="#c8d2de" />

      {template === 'industry' && (
        <>
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <rect x="19" y={47 + i * 23} width="22" height="16" rx="2" fill={accent} opacity="0.19" />
              <rect x="47" y={48 + i * 23} width="40" height="3" rx="1" fill={accent} opacity="0.82" />
              <path d={`M47 ${55 + i * 23}h44m-44 5h31`} stroke="#ccd5e0" strokeWidth="1.4" />
            </g>
          ))}
        </>
      )}

      {template === 'social' && (
        <>
          <path d="M19 82h74M19 66h74M19 50h74" stroke="#e0e5ec" strokeWidth="1" />
          <path
            d="M19 78 31 71 43 74 55 49 67 65 79 43 91 59"
            fill="none"
            stroke={accent}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="34" cy="104" r="12" fill="none" stroke="#dce0e6" strokeWidth="7" />
          <circle
            cx="34"
            cy="104"
            r="12"
            fill="none"
            stroke={accent}
            strokeWidth="7"
            strokeDasharray="45 76"
          />
          <path d="M55 96h33m-33 8h27m-27 8h35" stroke="#c9d2dd" strokeWidth="3" strokeLinecap="round" />
        </>
      )}

      {(template === 'commerce' || template === 'custom') && (
        <>
          <g fill={accent} opacity="0.18">
            <rect x="19" y="44" width="22" height="14" rx="2" />
            <rect x="44" y="44" width="22" height="14" rx="2" />
            <rect x="69" y="44" width="22" height="14" rx="2" />
          </g>
          {[59, 43, 36, 25].map((w, i) => (
            <g key={i}>
              <rect x="19" y={67 + i * 9} width="72" height="5" rx="1" fill="#e7edf1" />
              <rect x="19" y={67 + i * 9} width={w} height="5" rx="1" fill={accent} opacity="0.78" />
            </g>
          ))}
          <path d="M19 109h72m-72 5h56" stroke="#cdd5df" strokeWidth="1.4" />
        </>
      )}
    </svg>
  );
}
