const fs = require('fs')
const path = require('path')

const DATA_FILE = path.join(__dirname, 'data.json')

const DEFAULT_BRANCHES = [
  { code: '001', name: '重阳路支行' },
  { code: '002', name: '博望支行' },
  { code: '003', name: '马钢支行' },
  { code: '004', name: '花山支行' },
  { code: '005', name: '分行营业部' },
  { code: '006', name: '湖南路支行' },
  { code: '007', name: '东源支行' },
  { code: '008', name: '开发区支行' },
  { code: '009', name: '朱然公园支行' },
  { code: '010', name: '花山美居广场支行' },
  { code: '011', name: '市政广场支行' },
  { code: '012', name: '解放路支行' },
  { code: '013', name: '鹊桥支行' },
  { code: '014', name: '含山昭关路支行' },
  { code: '015', name: '含山支行营业部' },
  { code: '016', name: '当涂太白中路支行' },
  { code: '017', name: '当涂支行营业部' },
  { code: '018', name: '和县和州路支行' },
  { code: '019', name: '和县郑蒲港支行' },
  { code: '020', name: '和县支行营业部' }
]

function buildDefaultData() {
  return {
    adminUsers: [
      { username: 'root', password: '123456', name: '超级管理员', isRoot: true, createdAt: '系统内置' },
      { username: 'admin001', password: '123456', name: '普通管理员', isRoot: false, createdAt: '系统内置' }
    ],
    branchAccounts: DEFAULT_BRANCHES.map(b => ({
      username: 'branch' + b.code,
      password: '123456',
      code: b.code,
      name: b.name,
      createdAt: '系统内置'
    })),
    activities: [],
    customers: []
  }
}

let data = null

function save() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8')
}

function load() {
  if (!fs.existsSync(DATA_FILE)) {
    data = buildDefaultData()
    save()
    return data
  }
  try {
    data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
    const def = buildDefaultData()
    if (!Array.isArray(data.adminUsers) || !data.adminUsers.length) data.adminUsers = def.adminUsers
    if (!Array.isArray(data.branchAccounts) || !data.branchAccounts.length) data.branchAccounts = def.branchAccounts
    if (!Array.isArray(data.activities)) data.activities = []
    if (!Array.isArray(data.customers)) data.customers = []
  } catch (e) {
    data = buildDefaultData()
    save()
  }
  return data
}

function getData() {
  if (!data) load()
  return data
}

module.exports = { getData, save, load }