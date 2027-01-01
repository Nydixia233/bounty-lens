const projectsUrl = "https://www.taskcity.com/projects/";
const evidence = "https://taskcity.com/helps";
const limit = 12;
const entities = {
  amp: "&", apos: "'", gt: ">", hellip: "…", lt: "<", mdash: "—", nbsp: " ",
  ndash: "–", quot: '"', yen: "¥",
};

function plainText(html = "") {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
      if (!name.startsWith("#")) return Object.hasOwn(entities, name) ? entities[name] : entity;
      const value = Number(name.slice(1).replace(/^x/i, "0x"));
      return value <= 0x10ffff ? String.fromCodePoint(value) : entity;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function projectState(label) {
  if (/^(?:火热)?竞标中$/.test(label)) return "open";
  if (/^(?:竞标截止|竞标结束|已(?:截止|关闭|结束|选标|完成|取消)|工作中|进行中)$/.test(label)) {
    return "closed";
  }
  return "unknown";
}

function parseListings(html) {
  const cards = [...html.matchAll(/<div\b[^>]*\sclass\s*=\s*(["'])([^"']*)\1[^>]*>/gi)]
    .filter((card) => card[2].split(/\s+/).includes("media"));
  if (cards.length === 0) throw new Error("智城列表结构异常，找不到项目卡片");
  const seen = new Set();
  return cards.slice(0, limit).map((card, index) => {
    const row = html.slice(card.index + card[0].length, cards[index + 1]?.index);
    const headings = [...row.matchAll(/<h4\b[^>]*\sclass\s*=\s*(["'])([^"']*)\1[^>]*>([\s\S]*?)<\/h4>/gi)]
      .filter((heading) => heading[2].split(/\s+/).includes("media-heading"));
    const heading = headings[0];
    const link = heading?.[3].match(/<a\b[^>]*\shref\s*=\s*(["'])\/projects\/(\d+)\1[^>]*>([\s\S]*?)<\/a>/i);
    const id = link?.[2];
    const title = plainText(link?.[3]);
    const fields = row.match(/<div\b[^>]*\sclass\s*=\s*["'][^"']*\bborder-left\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const metadata = fields?.[1] ?? "";
    const status = plainText(metadata.match(/<span\b[^>]*\sclass\s*=\s*["']label\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1]);
    const date = metadata.match(/项目发布时间\s*[:：]\s*(\d{4}-\d{2}-\d{2})\s*</)?.[1];
    const reward = plainText(metadata.match(/项目预算\s*[:：]([\s\S]*?)<br\b/i)?.[1]);
    if (headings.length !== 1 || !id || !title || !date || !reward || seen.has(id)) {
      throw new Error(`智城列表结构异常，第 ${index + 1} 个项目缺少必需字段或编号重复`);
    }
    seen.add(id);

    const bids = plainText(metadata.match(/项目竞标\s*[:：]([\s\S]*?)<br\b/i)?.[1]);
    const bidCount = /^\d+$/.test(bids) ? Number(bids) : -1;
    const descriptionHtml = row.slice(heading.index + heading[0].length, fields.index);
    const description = plainText(descriptionHtml.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1]);
    const city = plainText(metadata.match(/城市\s*[:：]([\s\S]*?)<\/p>/i)?.[1]);
    const detail = [description, city && `城市 ${city}。`, status && `页面状态为${status}。`]
      .filter(Boolean)
      .join(" ");

    return {
      id: `tc-${id}`,
      source: "智城",
      title,
      url: new URL(id, projectsUrl).href,
      reward,
      payout: "alipay",
      evidence,
      ai: "unknown",
      fee: "unknown",
      state: projectState(status),
      date,
      deadline: "",
      proposals: bidCount <= 0x7fffffff ? bidCount : -1,
      detail,
      next: "投标前确认发包方近期活跃度、项目款托管、认证与提现费用，以及交付中可使用 AI 的范围。",
    };
  });
}

export async function collect() {
  let html;
  try {
    const response = await fetch(projectsUrl, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    html = await response.text();
  } catch (error) {
    throw new Error(`智城项目页请求失败 (${error.message})`, { cause: error });
  }
  return parseListings(html);
}
