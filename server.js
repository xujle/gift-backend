const express = require('express')
const cors = require('cors')
const jwt = require('jsonwebtoken')
const { randomUUID } = require('crypto')
const path = require('path')
const { getData, save, load } = require('./db')

const app = express()
const PORT = process.env.PORT || 3000
const SECRET = 'gift-system-secret-2024'

app.use(cors())
app.use(express.json({ limit: '20mb' }))

load()

// ---------- 工具 ----------
function maskName(name) {
  const str = String(name || '').trim()
  if (!str) return ''
  if (str.length === 1) return '*'
  if (str.length === 2) return str[0] + '*'
  return str[0] + '*'.repeat(str.length - 2) + str[str.length - 1]
}

function nowStr() {
  return new Date().toLocaleString()
}

function getActivityStatus(act) {
  if (!act || !act.startDate || !act.endDate) return '进行中'
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (today < act.startDate) return '未开始'
  if (today > act.endDate) return '已结束'
  return '进行中'
}

function publicAdmin(u) {
  return { username: u.username, name: u.name, isRoot: !!u.isRoot, createdAt: u.createdAt }
}

function publicBranch(b) {
  return { username: b.username, code: b.code, name: b.name, createdAt: b.createdAt }
}

// ---------- 鉴权 ----------
function auth(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return res.status(401).json({ message: '未登录' })
  try {
    req.user = jwt.verify(token, SECRET)
    next()
  } catch (e) {
    return res.status(401).json({ message: '登录已过期，请重新登录' })
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ message: '无权限' })
  next()
}

function requireRoot(req, res, next) {
  if (req.user.role !== 'admin' || !req.user.isRoot) return res.status(403).json({ message: '仅 root 可操作' })
  next()
}

// ---------- 健康检查 ----------
app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: nowStr() })
})

// ---------- 登录 ----------
app.post('/api/login', (req, res) => {
  const { role, username, password } = req.body || {}
  if (!role || !username || !password) return res.status(400).json({ message: '参数不完整' })
  const db = getData()

  if (role === 'admin') {
    const found = db.adminUsers.find(u => u.username === username)
    if (!found || found.password !== password) return res.status(400).json({ message: '账号或密码错误' })
    const user = {
      role: 'admin',
      username: found.username,
      name: found.name || found.username,
      isRoot: !!found.isRoot
    }
    const token = jwt.sign(user, SECRET, { expiresIn: '12h' })
    return res.json({ token, user })
  }

  const branch = db.branchAccounts.find(b => b.username === username)
  if (!branch || branch.password !== password) return res.status(400).json({ message: '账号或密码错误' })
  const user = {
    role: 'branch',
    username: branch.username,
    name: branch.name,
    branchCode: branch.code,
    branchName: branch.name
  }
  const token = jwt.sign(user, SECRET, { expiresIn: '12h' })
  res.json({ token, user })
})

// ---------- 管理端账号（root） ----------
app.get('/api/admin-users', auth, requireRoot, (req, res) => {
  const db = getData()
  res.json(db.adminUsers.map(publicAdmin))
})

app.post('/api/admin-users', auth, requireRoot, (req, res) => {
  const { username, password, name } = req.body || {}
  const u = String(username || '').trim()
  const p = String(password || '').trim()
  const n = String(name || '').trim() || u
  if (!u || !p) return res.status(400).json({ message: '账号和密码不能为空' })
  const db = getData()
  if (db.adminUsers.some(x => x.username === u)) return res.status(400).json({ message: '账号已存在' })
  db.adminUsers.push({ username: u, password: p, name: n, isRoot: false, createdAt: nowStr() })
  save()
  res.json({ ok: true })
})

app.delete('/api/admin-users/:username', auth, requireRoot, (req, res) => {
  const db = getData()
  const target = db.adminUsers.find(u => u.username === req.params.username)
  if (!target) return res.status(404).json({ message: '用户不存在' })
  if (target.isRoot) return res.status(400).json({ message: 'root 用户不可删除' })
  db.adminUsers = db.adminUsers.filter(u => u.username !== req.params.username)
  save()
  res.json({ ok: true })
})

app.put('/api/admin-users/:username/password', auth, requireRoot, (req, res) => {
  const { password } = req.body || {}
  const p = String(password || '').trim()
  if (!p) return res.status(400).json({ message: '密码不能为空' })
  const db = getData()
  const target = db.adminUsers.find(u => u.username === req.params.username)
  if (!target) return res.status(404).json({ message: '用户不存在' })
  target.password = p
  save()
  res.json({ ok: true })
})

// ---------- 网点账号 ----------
app.get('/api/branch-accounts', auth, (req, res) => {
  const db = getData()
  res.json(db.branchAccounts.map(publicBranch))
})

app.post('/api/branch-accounts', auth, requireRoot, (req, res) => {
  const { username, password, name, code } = req.body || {}
  const u = String(username || '').trim()
  const p = String(password || '').trim() || '123456'
  const n = String(name || '').trim()
  if (!u) return res.status(400).json({ message: '账号不能为空' })
  if (!n) return res.status(400).json({ message: '网点名称不能为空' })
  const db = getData()
  if (db.branchAccounts.some(b => b.username === u)) return res.status(400).json({ message: '账号已存在' })

  const usedCodes = new Set(db.branchAccounts.map(b => b.code))
  let finalCode = String(code || '').trim()
  if (finalCode) {
    if (usedCodes.has(finalCode)) return res.status(400).json({ message: '网点代码已存在' })
  } else {
    const m = u.match(/(\d+)$/)
    let num = m ? parseInt(m[1], 10) : db.branchAccounts.length + 1
    if (!Number.isFinite(num) || num < 1) num = db.branchAccounts.length + 1
    do {
      finalCode = String(num).padStart(3, '0')
      num++
    } while (usedCodes.has(finalCode))
  }

  db.branchAccounts.push({ username: u, password: p, code: finalCode, name: n, createdAt: nowStr() })
  save()
  res.json({ ok: true })
})

app.delete('/api/branch-accounts/:username', auth, requireRoot, (req, res) => {
  const db = getData()
  const exists = db.branchAccounts.some(b => b.username === req.params.username)
  if (!exists) return res.status(404).json({ message: '账号不存在' })
  db.branchAccounts = db.branchAccounts.filter(b => b.username !== req.params.username)
  save()
  res.json({ ok: true })
})

app.put('/api/branch-accounts/:username/password', auth, requireRoot, (req, res) => {
  const { password } = req.body || {}
  const p = String(password || '').trim()
  if (!p) return res.status(400).json({ message: '密码不能为空' })
  const db = getData()
  const target = db.branchAccounts.find(b => b.username === req.params.username)
  if (!target) return res.status(404).json({ message: '账号不存在' })
  target.password = p
  save()
  res.json({ ok: true })
})

// ---------- 活动 ----------
function activityWithStats(act, db) {
  const list = db.customers.filter(c => c.activityId === act.id)
  const redeemed = list.filter(c => c.status === '已核销').length
  return {
    ...act,
    status: getActivityStatus(act),
    total: list.length,
    redeemed,
    pending: list.length - redeemed
  }
}

app.get('/api/activities', auth, (req, res) => {
  const db = getData()
  const list = db.activities
    .slice()
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map(a => activityWithStats(a, db))
  res.json(list)
})

app.get('/api/activities/:id', auth, (req, res) => {
  const db = getData()
  const act = db.activities.find(a => a.id === req.params.id)
  if (!act) return res.status(404).json({ message: '活动不存在' })
  res.json(activityWithStats(act, db))
})

app.post('/api/activities', auth, requireAdmin, (req, res) => {
  const { name, startDate, endDate } = req.body || {}
  if (!name || !startDate || !endDate) return res.status(400).json({ message: '请填写活动名称和起止时间' })
  const db = getData()
  const item = {
    id: 'act_' + randomUUID(),
    name: String(name).trim(),
    startDate,
    endDate,
    createdAt: nowStr()
  }
  db.activities.unshift(item)
  save()
  res.json(item)
})

app.put('/api/activities/:id', auth, requireAdmin, (req, res) => {
  const { name, startDate, endDate } = req.body || {}
  const db = getData()
  const act = db.activities.find(a => a.id === req.params.id)
  if (!act) return res.status(404).json({ message: '活动不存在' })
  if (name !== undefined) act.name = String(name).trim()
  if (startDate !== undefined) act.startDate = startDate
  if (endDate !== undefined) act.endDate = endDate
  save()
  res.json(act)
})

app.delete('/api/activities/:id', auth, requireAdmin, (req, res) => {
  const db = getData()
  const exists = db.activities.some(a => a.id === req.params.id)
  if (!exists) return res.status(404).json({ message: '活动不存在' })
  db.activities = db.activities.filter(a => a.id !== req.params.id)
  db.customers = db.customers.filter(c => c.activityId !== req.params.id)
  save()
  res.json({ ok: true })
})

app.delete('/api/activities/:id/customers', auth, requireAdmin, (req, res) => {
  const db = getData()
  db.customers = db.customers.filter(c => c.activityId !== req.params.id)
  save()
  res.json({ ok: true })
})

// ---------- 清空所有业务数据 ----------
app.post('/api/admin/clear-all', auth, requireAdmin, (req, res) => {
  const db = getData()
  db.activities = []
  db.customers = []
  save()
  res.json({ ok: true })
})

// ---------- 客户 ----------
function customerForUser(c, user) {
  if (user.role === 'branch') {
    return { ...c, name: maskName(c.name) }
  }
  return c
}

app.get('/api/activities/:id/customers', auth, (req, res) => {
  const db = getData()
  const act = db.activities.find(a => a.id === req.params.id)
  if (!act) return res.status(404).json({ message: '活动不存在' })

  let list = db.customers.filter(c => c.activityId === req.params.id)
  const { keyword, status } = req.query

  if (req.user.role === 'branch') {
    if (keyword) {
      const k = String(keyword).trim()
      list = list.filter(c => c.phone === k || c.name === k)
    } else if (status === '已核销') {
      list = list.filter(c => c.status === '已核销' && c.redeemBranch === req.user.branchCode)
    } else {
      list = []
    }
    return res.json(list.map(c => customerForUser(c, req.user)))
  }

  if (status) list = list.filter(c => c.status === status)
  res.json(list.map(c => customerForUser(c, req.user)))
})

app.post('/api/activities/:id/customers/import', auth, requireAdmin, (req, res) => {
  const db = getData()
  const act = db.activities.find(a => a.id === req.params.id)
  if (!act) return res.status(404).json({ message: '活动不存在' })
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : []
  const inAct = db.customers.filter(c => c.activityId === req.params.id)
  const phoneSet = new Set(inAct.map(c => c.phone))
  const nameSet = new Set(inAct.map(c => c.name))
  const added = []
  const skipped = []

  for (const row of rows) {
    const phone = String(row.phone || '').trim()
    const name = String(row.name || '').trim()
    if (!phone || !name) {
      skipped.push({ phone, name, reason: '缺少手机号或姓名' })
      continue
    }
    if (phoneSet.has(phone)) {
      skipped.push({ phone, name, reason: '手机号已存在' })
      continue
    }
    if (nameSet.has(name)) {
      skipped.push({ phone, name, reason: '姓名已存在' })
      continue
    }
    phoneSet.add(phone)
    nameSet.add(name)
    added.push({
      id: 'c_' + randomUUID(),
      activityId: req.params.id,
      phone,
      name,
      status: '待核销',
      redeemTime: '',
      redeemBranch: '',
      redeemBranchName: '',
      createdAt: nowStr()
    })
  }
  if (added.length) {
    db.customers.push(...added)
    save()
  }
  res.json({ addedCount: added.length, skipped })
})

app.post('/api/activities/:id/customers', auth, requireAdmin, (req, res) => {
  const db = getData()
  const act = db.activities.find(a => a.id === req.params.id)
  if (!act) return res.status(404).json({ message: '活动不存在' })
  const phone = String(req.body?.phone || '').trim()
  const name = String(req.body?.name || '').trim()
  if (!phone || !name) return res.status(400).json({ message: '请填写手机号和姓名' })
  const inAct = db.customers.filter(c => c.activityId === req.params.id)
  if (inAct.some(c => c.phone === phone)) return res.status(400).json({ message: '手机号已存在' })
  if (inAct.some(c => c.name === name)) return res.status(400).json({ message: '姓名已存在' })
  const item = {
    id: 'c_' + randomUUID(),
    activityId: req.params.id,
    phone,
    name,
    status: '待核销',
    redeemTime: '',
    redeemBranch: '',
    redeemBranchName: '',
    createdAt: nowStr()
  }
  db.customers.push(item)
  save()
  res.json(item)
})

app.put('/api/customers/:id', auth, requireAdmin, (req, res) => {
  const db = getData()
  const target = db.customers.find(c => c.id === req.params.id)
  if (!target) return res.status(404).json({ message: '客户不存在' })

  const patch = req.body || {}
  const phone = String(patch.phone ?? target.phone).trim()
  const name = String(patch.name ?? target.name).trim()
  if (!phone || !name) return res.status(400).json({ message: '手机号和姓名不能为空' })

  const others = db.customers.filter(c => c.activityId === target.activityId && c.id !== target.id)
  if (others.some(c => c.phone === phone)) return res.status(400).json({ message: '手机号已存在' })
  if (others.some(c => c.name === name)) return res.status(400).json({ message: '姓名已存在' })

  target.phone = phone
  target.name = name

  if (patch.status !== undefined) {
    if (patch.status === '已核销') {
      const branch = db.branchAccounts.find(b => b.code === patch.redeemBranch)
      if (!branch) return res.status(400).json({ message: '请选择有效的核销网点' })
      target.status = '已核销'
      target.redeemBranch = branch.code
      target.redeemBranchName = branch.name
      target.redeemTime = patch.redeemTime || target.redeemTime || nowStr()
    } else {
      target.status = '待核销'
      target.redeemBranch = ''
      target.redeemBranchName = ''
      target.redeemTime = ''
    }
  }
  save()
  res.json(target)
})

app.delete('/api/customers/:id', auth, requireAdmin, (req, res) => {
  const db = getData()
  const exists = db.customers.some(c => c.id === req.params.id)
  if (!exists) return res.status(404).json({ message: '客户不存在' })
  db.customers = db.customers.filter(c => c.id !== req.params.id)
  save()
  res.json({ ok: true })
})

app.post('/api/customers/batch-delete', auth, requireAdmin, (req, res) => {
  const ids = new Set(Array.isArray(req.body?.ids) ? req.body.ids : [])
  const db = getData()
  db.customers = db.customers.filter(c => !ids.has(c.id))
  save()
  res.json({ ok: true })
})

app.post('/api/customers/batch-reset', auth, requireAdmin, (req, res) => {
  const ids = new Set(Array.isArray(req.body?.ids) ? req.body.ids : [])
  const db = getData()
  db.customers.forEach(c => {
    if (ids.has(c.id)) {
      c.status = '待核销'
      c.redeemBranch = ''
      c.redeemBranchName = ''
      c.redeemTime = ''
    }
  })
  save()
  res.json({ ok: true })
})

app.post('/api/customers/batch-redeem', auth, requireAdmin, (req, res) => {
  const ids = new Set(Array.isArray(req.body?.ids) ? req.body.ids : [])
  const branchCode = req.body?.branchCode
  const db = getData()
  const branch = db.branchAccounts.find(b => b.code === branchCode)
  if (!branch) return res.status(400).json({ message: '请选择有效的核销网点' })
  const time = nowStr()
  db.customers.forEach(c => {
    if (ids.has(c.id)) {
      c.status = '已核销'
      c.redeemBranch = branch.code
      c.redeemBranchName = branch.name
      c.redeemTime = time
    }
  })
  save()
  res.json({ ok: true })
})

// 网点端核销
app.post('/api/customers/:id/redeem', auth, (req, res) => {
  if (req.user.role !== 'branch') return res.status(403).json({ message: '仅网点端可核销' })
  const db = getData()
  const target = db.customers.find(c => c.id === req.params.id)
  if (!target) return res.status(404).json({ message: '客户不存在' })
  if (target.status === '已核销') return res.status(400).json({ message: '该客户已核销' })
  target.status = '已核销'
  target.redeemBranch = req.user.branchCode
  target.redeemBranchName = req.user.branchName
  target.redeemTime = nowStr()
  save()
  res.json(customerForUser(target, req.user))
})


// ---------- 托管前端打包文件 ----------
const distDir = path.join(__dirname, 'public')
app.use(express.static(distDir))

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next()
  res.sendFile(path.join(distDir, 'index.html'))
})


// ---------- 启动 ----------
app.listen(PORT, '0.0.0.0', () => {
  console.log(`后端已启动: http://localhost:${PORT}`)
  console.log(`健康检查: http://localhost:${PORT}/api/health`)
})