require('dotenv').config();
const db = require('./db')
const express = require('express');
const app = express();
app.use(express.json());
app.use(express.static('public')); // 托管前端页面

const API_KEY = process.env.OPENAI_API_KEY;
if (!API_KEY) {
  console.error('❌ 请设置 OPENAI_API_KEY 环境变量');
  process.exit(1);
}
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  // 如果是预检请求，直接返回 200
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// 健康检查（云平台必备）
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'ai-proxy' });
});
app.post('/summary', async (req, res) => {
  const userText = req.body.text?.trim();
  if (!userText) {
    return res.status(400).json({ error: '请提供文本' });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*',
  });

  const prompt = `请用200字以内概括以下内容：\n${userText}`;

  try {
    const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: 'glm-4-flash',
        messages: [{ role: 'user', content: prompt }],
        stream: true,
        temperature: 0.7,
      }),
    });

    if (!response.ok) {
      res.write(`data: ${JSON.stringify({ error: 'API调用失败' })}\n\n`);
      res.end();
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullSummary = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;

        const payload = trimmed.slice(6);
        if (payload === '[DONE]') {
          console.log(`🔍 [DEBUG] 收到 DONE 信号，fullSummary 长度: ${fullSummary.length}`);

          if (fullSummary) {
            console.log(`🛠️ 准备保存，原文长度: ${userText.length}，摘要长度: ${fullSummary.length}`);
            await db.insertSummary(userText, fullSummary);
            // try {
            //   saveHistory(userText, fullSummary);
            //   console.log(`✅ 保存成功！`);
            // } catch (err) {
            //   console.error(`❌ 保存失败:`, err.message);
            // }
          } else {
            console.warn(`⚠️ fullSummary 为空，跳过保存`);
          }

          res.write(`data: [DONE]\n\n`);
          res.end();
          return;
        }

        try {
          const json = JSON.parse(payload);
          const content = json.choices?.[0]?.delta?.content;
          if (content) {
            fullSummary += content; // 拼接完整内容
            res.write(`data: ${JSON.stringify({ content })}\n\n`);
          }
        } catch (e) { /* 忽略 */ }
      }
    }
    res.end();
  } catch (error) {
    res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
    res.end();
  }
});

const fs = require('fs');
const HISTORY_FILE = './data/history.json';

function saveHistory(original, summary) {
  console.log(`📂 saveHistory 被调用，写入路径: ${HISTORY_FILE}`);
  const history = loadHistory();
  history.push({ original, summary, time: new Date().toISOString() });
  try {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
    console.log(`✅ 写入成功，当前共 ${history.length} 条记录`);
  } catch (err) {
    console.error(`❌ 写入文件异常:`, err.message);
  }
}
function loadHistory() {
  try {
    return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {
    return [];
  }
}


app.get('/history', async (req, res) => {
  try {
    const rows = await db.getAllSummaries(20);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 服务器运行在端口 ${PORT}`);
  console.log(`📊 健康检查: http://localhost:${PORT}/health`);
});