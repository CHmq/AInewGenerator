// db.js - SQLite 数据库操作
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

// 数据库文件路径（放在项目根目录）
// const DB_PATH = path.join(__dirname, './data/data.db');
// ★★★ 数据库路径改为 data 目录下 ★★★
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'data.db');

// 确保 data 目录存在（如果不存在则创建）
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR);
  console.log('📁 创建数据目录:', DATA_DIR);
}

const db = new sqlite3.Database(DB_PATH);

// 初始化表结构（如果不存在）
db.run(`
  CREATE TABLE IF NOT EXISTS summaries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    original_text TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`, (err) => {
  if (err) {
    console.error('❌ 创建表失败:', err.message);
  } else {
    console.log('✅ 数据库表已准备就绪');
  }
});

// 插入一条记录
function insertSummary(originalText, summaryText) {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(`
      INSERT INTO summaries (original_text, summary) VALUES (?, ?)
    `);
    stmt.run(originalText, summaryText, function(err) {
      if (err) return reject(err);
      resolve({ id: this.lastID });
    });
    stmt.finalize();
  });
}

// 查询所有记录（按时间倒序）
function getAllSummaries(limit = 20) {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT * FROM summaries ORDER BY created_at DESC LIMIT ?
    `, [limit], (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

module.exports = { db, insertSummary, getAllSummaries };