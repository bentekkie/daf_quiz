import { YearMonthDayTag, type QuizTypeName, type YearMonthDay } from "@/lib/types";
import type { Language } from "@/lib/i18n";

export interface SefariaData {
  ref: string;
  sefariaRef: string;
  text: string;
  title: string;
}

type NestedText = string | NestedText[];

// Helper to flatten nested arrays which can occur in Sefaria's API response
const flattenText = (arr: NestedText): string[] => {
  if (typeof arr === 'string') {
    return [arr]
  }
  return arr.reduce<string[]>((acc, val) => 
    Array.isArray(val) ? acc.concat(flattenText(val)) : acc.concat(val),
    []
  );
};

export function getSefariaHeaders(
  apiKey: string | undefined = process.env.SEFARIA_API_KEY,
): Record<string, string> {
  const headers: Record<string, string> = {
    accept: 'application/json',
  };
  const trimmedKey = apiKey?.trim();
  if (trimmedKey) {
    headers['x-api-key'] = trimmedKey;
  }
  return headers;
}

function warnIfKeyRejected(res: Response, endpoint: string): void {
  const keyStatus = res.headers.get('x-sefaria-key-status');
  if (keyStatus) {
    console.warn(
      `Sefaria API key was not accepted for ${endpoint} (x-sefaria-key-status: ${keyStatus}).`,
    );
  }
}

export async function getTodaysSefariaData(
  quizType: QuizTypeName,
  date: YearMonthDay,
  lang: Language = 'en',
): Promise<SefariaData> {
  const dateTag = YearMonthDayTag(date);
  const headers = getSefariaHeaders();
  try {
    const calendarRes = await fetch(`https://www.sefaria.org/api/calendars?diaspora=1&year=${date.year}&month=${date.month}&day=${date.day}`, {
      headers,
      next: { revalidate: 86400, tags: ['sefaria-calendar', dateTag] }, // Cache for 24h, but tag with date.
    });
    warnIfKeyRejected(calendarRes, 'calendars');

    if (!calendarRes.ok) {
      throw new Error(`Failed to fetch Sefaria calendar: ${calendarRes.status} ${calendarRes.statusText}`.trim());
    }
    const calendarData = await calendarRes.json();
    
    const calendarItem = calendarData.calendar_items.find(
      (item: { title: { en: string }; ref?: string; displayValue?: { en?: string; he?: string } }) => item.title.en === quizType
    );

    if (!calendarItem || !calendarItem.ref) {
      throw new Error(`${quizType} not found in Sefaria calendar for today.`);
    }

    const itemRef: string = calendarItem.ref;
    const displayRef: string =
      lang === 'he' ? (calendarItem.displayValue?.he || itemRef) : itemRef;
    const versionParam = lang === 'he' ? 'hebrew' : 'english';

    // Fetch the text of the item. commentary=0 removes commentaries, context=1 ensures we get the full page.
    const textRes = await fetch(`https://www.sefaria.org/api/v3/texts/${itemRef}?commentary=0&context=1&version=${versionParam}`, {
      headers,
      next: { revalidate: 86400 }, // Cache text for 24 hours
    });
    warnIfKeyRejected(textRes, `texts/${itemRef}`);

    if (!textRes.ok) {
      throw new Error(`Failed to fetch text for ${itemRef}: ${textRes.status} ${textRes.statusText}`.trim());
    }

    const textData = await textRes.json();
    
    const rawText: NestedText = textData.versions[0]?.text ?? [];
    let text = '';
    switch (quizType) {
      case "Daf Yomi": {
        if (Array.isArray(rawText) && Array.isArray(rawText[0])) {
          const atext = flattenText(rawText[0]);
          const btext = rawText[1] ? flattenText(rawText[1]) : [];
          const parts: string[] = [];
          if (atext.length > 0) {
            parts.push(atext.map((l, i) => `${i + 1}, side A: ${l}`).join('\n'));
          }
          if (btext.length > 0) {
            parts.push(btext.map((l, i) => `${i + 1}, side B: ${l}`).join('\n'));
          }
          text = parts.join('\n');
        } else {
          // Single-amud daf (e.g. final page of a tractate like Arakhin 34a) returns a flat string[].
          const sideLabel = itemRef.endsWith('b') ? 'side B' : 'side A';
          const lines = flattenText(rawText);
          text = lines.map((l, i) => `${i + 1}, ${sideLabel}: ${l}`).join('\n');
        }
        break;
      }
      default: {
        const lines: string[] = flattenText(rawText);
        text = lines.map((l, i) => `${i + 1}: ${l}`).join('\n');
        break;
      }
    }

    if (!text) {
      throw new Error(`Text for ${itemRef} is empty or not available.`);
    }

    return { ref: displayRef, sefariaRef: itemRef, text: text, title: calendarItem.title.en };
  } catch (error) {
    console.error(`Error fetching today's ${quizType}:`, error);
    // Re-throw a more user-friendly error for the UI to catch
    throw new Error(`Could not retrieve today's ${quizType} page from Sefaria.org. The service may be temporarily unavailable.`);
  }
}
