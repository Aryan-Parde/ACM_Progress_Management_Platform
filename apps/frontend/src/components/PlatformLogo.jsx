import { useState } from 'react';

// Official platform icons live in public/platform-icons/.
const ICON_FILES = {
    github: 'github.svg',
    tensortonic: 'tensortonic.ico',
    kaggle: 'kaggle.ico',
    leetcode: 'leetcode.png',
    codestudio: 'codestudio.ico',
    geeksforgeeks: 'geeksforgeeks.svg',
    interviewbit: 'interviewbit.ico',
    codechef: 'codechef.svg',
    codeforces: 'codeforces.png',
    hackerrank: 'hackerrank.png',
    hackerearth: 'hackerearth.png',
    atcoder: 'atcoder.png',
    algomaster: 'algomaster.ico',
};
const SIZES = { sm: 'h-8 w-8 p-1', md: 'h-9 w-9 p-1.5' };

/** Real platform logo on a white tile; falls back to the coloured monogram. */
export function PlatformLogo({ platform, size = 'md' }) {
    const [failed, setFailed] = useState(false);
    const file = ICON_FILES[platform.key];
    if (!file || failed) {
        return (<span className={`flex shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ring-1 ${SIZES[size].replace(/p-\S+/, '')} ${platform.tile}`}>
        {platform.monogram}
      </span>);
    }
    return (<span className={`flex shrink-0 items-center justify-center rounded-lg bg-white ring-1 ring-slate-200 ${SIZES[size]}`}>
      <img src={`${import.meta.env.BASE_URL}platform-icons/${file}`} alt={`${platform.name} logo`} loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-contain"/>
    </span>);
}
