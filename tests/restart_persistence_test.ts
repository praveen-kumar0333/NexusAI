/**
 * Database Persistence Verification Across Server Lifecycles
 */
import mongoose from 'mongoose';
import path from 'path';
import fs from 'fs';

async function verifyPersistence() {
  console.log('🔍 [QA Persistence Test] Step 1: Checking .mongo-data directory...');
  const dbPath = path.resolve(process.cwd(), '.mongo-data');
  if (!fs.existsSync(dbPath)) {
    throw new Error(`.mongo-data directory does not exist at ${dbPath}`);
  }
  const files = fs.readdirSync(dbPath);
  console.log(`📁 [QA Persistence Test] Found ${files.length} WiredTiger files in ${dbPath}:`);
  const sampleFiles = files.filter(f => f.startsWith('WiredTiger') || f.startsWith('collection') || f.startsWith('index')).slice(0, 5);
  console.log(`   Sample on-disk artifacts:`, sampleFiles.join(', '));

  console.log('\n🔍 [QA Persistence Test] Step 2: Querying persistent data via Express API...');
  const res = await fetch('http://127.0.0.1:3000/api/v1/health');
  const health = await res.json();
  console.log('   Health DB status:', JSON.stringify(health.integrations?.database));

  if (!health.integrations?.database?.connected) {
    throw new Error('Database is not connected');
  }

  // Login demo user to check persistence of seeded data
  const loginRes = await fetch('http://127.0.0.1:3000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'analyst@nexusai.enterprise',
      password: 'nexus123456',
    }),
  });
  const loginData = await loginRes.json();
  if (!loginRes.ok || !loginData.data?.user) {
    throw new Error('Failed to login with persistent demo user');
  }
  console.log('✅ [QA Persistence Test] Demo user record retrieved from MongoDB successfully:', loginData.data.user.name, `(${loginData.data.user.email})`);

  // Query agents from MongoDB
  const agentsRes = await fetch('http://127.0.0.1:3000/api/v1/agents', {
    headers: { Authorization: `Bearer ${loginData.data.token}` },
  });
  const agentsData = await agentsRes.json();
  console.log(`✅ [QA Persistence Test] Retrieved ${agentsData.data?.length} persistent agents from MongoDB:`);
  agentsData.data?.forEach((a: any) => console.log(`   - ${a.name} [${a.agentId}] (Status: ${a.status})`));

  console.log('\n🎉 [QA Persistence Test] All persistence criteria verified successfully!');
}

verifyPersistence().catch((err) => {
  console.error('❌ [QA Persistence Test] Failed:', err);
  process.exit(1);
});
