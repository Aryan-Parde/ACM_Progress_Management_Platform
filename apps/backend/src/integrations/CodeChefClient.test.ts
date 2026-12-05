import { describe, expect, it } from 'vitest';
import {
  parseCodeChefProfileHtml,
  parseCodeChefRecentSubmissions,
} from './CodeChefClient.js';

describe('parseCodeChefProfileHtml', () => {
  it('extracts rating, ranks, stars, solved count, and contest history from CodeChef HTML', () => {
    const sampleHtml = `
      <div class="rating-header text-center">
        <div class="rating-number">1542</div>
        <div class="rating-star"><span>&#9733;</span><span>&#9733;</span></div>
        <small>(Highest Rating 1585)</small>
      </div>
      <div class="rating-ranks">
        <ul class="inline-list">
          <li><a href="/ratings/all"><strong>23,410</strong></a>Global Rank</li>
          <li><a href="/ratings/all?filterBy=Country%3DIndia"><strong>19,120</strong></a>Country Rank</li>
        </ul>
      </div>
      <h3>Total Problems Solved: 107</h3>
      <script>
        var all_rating = [{"code":"START160","rating":"1490","rank":"1820","name":"Starters 160","end_date":"2026-11-15 22:00:00"},{"code":"START162","rating":"1542","rank":"940","name":"Starters 162","end_date":"2026-11-29 22:00:00"}];
      </script>
    `;

    const res = parseCodeChefProfileHtml(
      sampleHtml,
      'code_crafter29',
      'member-007',
      null
    );

    expect(res.stats.rating).toBe(1542);
    expect(res.stats.highestRating).toBe(1585);
    expect(res.stats.stars).toBe('2★');
    expect(res.stats.globalRank).toBe(23410);
    expect(res.stats.countryRank).toBe(19120);
    expect(res.stats.solvedCount).toBe(107);
    expect(res.contests).toHaveLength(2);
    expect(res.contests[1].ratingDelta).toBe(52);
  });

  it('parses accepted CodeChef recent submissions and ignores wrong answers', () => {
    const nowMs = Date.parse('2026-12-05T18:10:00+05:30');
    const contentHtml = `
      <table><tbody>
        <tr><td title='2 min ago'><span class='tooltips'><span class='tooltiptext'>2 min ago</span></span></td><td title='PHOTOSHT'><a href='/problems/PHOTOSHT' target='_blank'>PHOTOSHT</a></td><td title='(100)'><span title='accepted'><img src='https://cdn.codechef.com/misc/tick-icon.gif'></span></td><td title='C++'>C++</td><td><a href='/viewsolution/1405649328'>View</a></td></tr>
        <tr><td title='3 min ago'><span class='tooltips'><span class='tooltiptext'>3 min ago</span></span></td><td title='PHOTOSHT'><a href='/problems/PHOTOSHT' target='_blank'>PHOTOSHT</a></td><td title=''><span title='wrong answer'><img src='https://cdn.codechef.com/misc/cross-icon.gif'></span></td><td title='C++'>C++</td><td><a href='/viewsolution/1405649079'>View</a></td></tr>
        <tr><td title='09:02 PM 02/12/26'><span class='tooltips'><span class='tooltiptext'>09:02 PM 02/12/26</span></span></td><td title='PHOTOSHT'><a href='/START267C/problems/PHOTOSHT' target='_blank'>PHOTOSHT</a></td><td title='(100)'><span title='accepted'><img src='https://cdn.codechef.com/misc/tick-icon.gif'></span></td><td title='C++'>C++</td><td><a href='/viewsolution/1404298953'>View</a></td></tr>
      </tbody></table>
    `;

    const subs = parseCodeChefRecentSubmissions(contentHtml, nowMs);
    expect(subs).toHaveLength(2);
    expect(subs[0]).toEqual({
      problemCode: 'PHOTOSHT',
      timestamp: Math.floor((nowMs - 120_000) / 1000),
      lang: 'C++',
      url: 'https://www.codechef.com/viewsolution/1405649328',
    });
    expect(subs[1].url).toBe('https://www.codechef.com/viewsolution/1404298953');
  });
});
