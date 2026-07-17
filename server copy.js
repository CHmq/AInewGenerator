require('dotenv').config();
const db = require('./db')
const express = require('express');
const app = express();
app.use(express.json());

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

// // ★★★ 核心流式接口：前端请求这个接口，会收到 SSE 流 ★★★
// app.post('/chat', async (req, res) => {
//   const userMessage = req.body.message || '你好';

//   // 设置 SSE 响应头
//   res.writeHead(200, {
//     'Content-Type': 'text/event-stream',
//     'Cache-Control': 'no-cache',
//     'Connection': 'keep-alive',
//     'Access-Control-Allow-Origin': '*', // 允许跨域
//   });

//   try {
//     // 调用智谱 AI 流式接口（和你昨天在 stream.js 里写的一模一样）
//     const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
//       method: 'POST',
//       headers: {
//         'Content-Type': 'application/json',
//         'Authorization': `Bearer ${API_KEY}`,
//       },
//       body: JSON.stringify({
//         model: 'glm-4-flash',
//         messages: [{ role: 'user', content: userMessage }],
//         stream: true,
//         temperature: 0.7,
//       }),
//     });

//     if (!response.ok) {
//       res.write(`data: ${JSON.stringify({ error: 'API调用失败' })}\n\n`);
//       res.end();
//       return;
//     }

//     // 读取流并转发
//     const reader = response.body.getReader();
//     const decoder = new TextDecoder('utf-8');
//     let buffer = '';

//     while (true) {
//       const { done, value } = await reader.read();
//       if (done) break;

//       buffer += decoder.decode(value, { stream: true });
//       const lines = buffer.split('\n');
//       buffer = lines.pop() || '';

//       for (const line of lines) {
//         const trimmed = line.trim();
//         if (!trimmed || !trimmed.startsWith('data: ')) continue;

//         const payload = trimmed.slice(6);
//         if (payload === '[DONE]') {
//           res.write(`data: [DONE]\n\n`);
//           res.end();
//           return;
//         }

//         try {
//           const json = JSON.parse(payload);
//           const content = json.choices?.[0]?.delta?.content;
//           if (content) {
//             // 按照 SSE 标准格式发送数据
//             res.write(`data: ${JSON.stringify({ content })}\n\n`);
//           }
//         } catch (e) { /* 忽略 */ }
//       }
//     }
//     res.end();
//   } catch (error) {
//     res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
//     res.end();
//   }
// });
app.post('/chat', async (req, res) => {
  const userMessage = req.body.message || '你好';

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*',
  });

  // ★★★ 用来存完整回复的变量 ★★★
  let fullContent = ''; 

  try {
    const response = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: 'glm-4-flash',
        messages: [{ role: 'user', content: userMessage }],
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
          // ★★★ 流结束：将完整内容存入 SQLite ★★★
          if (fullContent) {
            db.insertSummary(userMessage, fullContent);
            console.log(`💾 已保存对话 (${fullContent.length} 字)`);
          }
          res.write(`data: [DONE]\n\n`);
          res.end();
          return;
        }

        try {
          const json = JSON.parse(payload);
          const content = json.choices?.[0]?.delta?.content;
          if (content) {
            fullContent += content; // 拼接完整内容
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

app.get('/history', (req, res) => {
  try {
    const data = db.getAllSummaries();
    res.json({ code: 0, data: data });
  } catch (error) {
    res.status(500).json({ code: -1, msg: error.message });
  }
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
  console.log(`🚀 服务器运行在端口 ${PORT}`);
  console.log(`📊 健康检查: http://localhost:${PORT}/health`);
});