# ============================================
# ProofHire API - Endpoint Testing Guide
# ============================================

## Prerequisites
- Server running on http://localhost:3001
- Node.js with all dependencies installed
- PowerShell access for curl/Invoke-WebRequest

## Test Cases

### 1. HEALTH CHECK
```powershell
Invoke-WebRequest -Uri http://localhost:3001/api/health -Method GET
```
Expected: 200 OK with server status

### 2. REGISTER NEW USER (SEEKER)
```powershell
$body = @{
    email = "seeker1@test.com"
    password = "password123"
    role = "seeker"
    name = $null
    company = $null
} | ConvertTo-Json

Invoke-WebRequest -Uri http://localhost:3001/api/register `
    -Method POST `
    -Headers @{"Content-Type"="application/json"} `
    -Body $body
```
Expected: 201 Created with user object

### 3. REGISTER NEW USER (PROVIDER)
```powershell
$body = @{
    email = "provider1@test.com"
    password = "password123"
    role = "provider"
    name = "John Doe"
    company = "Tech Corp"
} | ConvertTo-Json

Invoke-WebRequest -Uri http://localhost:3001/api/register `
    -Method POST `
    -Headers @{"Content-Type"="application/json"} `
    -Body $body
```
Expected: 201 Created with user object

### 4. LOGIN SEEKER
```powershell
$body = @{
    email = "seeker1@test.com"
    password = "password123"
} | ConvertTo-Json

$response = Invoke-WebRequest -Uri http://localhost:3001/api/login `
    -Method POST `
    -Headers @{"Content-Type"="application/json"} `
    -Body $body

$response.Content | ConvertFrom-Json
```
Expected: 200 OK with user object and role="seeker"

### 5. LOGIN PROVIDER
```powershell
$body = @{
    email = "provider1@test.com"
    password = "password123"
} | ConvertTo-Json

$response = Invoke-WebRequest -Uri http://localhost:3001/api/login `
    -Method POST `
    -Headers @{"Content-Type"="application/json"} `
    -Body $body

$response.Content | ConvertFrom-Json
```
Expected: 200 OK with user object and role="provider"

### 6. GET USER PROFILE
```powershell
# Replace USER_ID with actual user ID from login response
Invoke-WebRequest -Uri http://localhost:3001/api/user/USER_ID -Method GET
```
Expected: 200 OK with user details

### 7. SEARCH SEEKERS BY SKILL
```powershell
Invoke-WebRequest -Uri "http://localhost:3001/api/seekers?skill=Python" -Method GET
```
Expected: 200 OK with list of seekers

### 8. GET RANKED SEEKERS (AI RANKING)
```powershell
Invoke-WebRequest -Uri http://localhost:3001/api/seekers/ranked -Method GET
```
Expected: 200 OK with ranked seekers sorted by AI score

### 9. LIST ADMIN USERS
```powershell
Invoke-WebRequest -Uri "http://localhost:3001/api/admin/users?admin_key=admin-demo-key" -Method GET
```
Expected: 200 OK with all users including role visibility

### 10. LIST ADMIN PROOFS
```powershell
Invoke-WebRequest -Uri "http://localhost:3001/api/admin/proofs?admin_key=admin-demo-key" -Method GET
```
Expected: 200 OK with all proofs

### 11. CHAT HISTORY
```powershell
# Replace with actual seeker/provider IDs
Invoke-WebRequest -Uri "http://localhost:3001/api/chat/SEEKER_ID/PROVIDER_ID" -Method GET
```
Expected: 200 OK with chat message history

## Frontend Testing

### 1. Open Frontend
```
http://localhost:5500 (via Live Server)
or
c:\Users\Sulthan\.vscode\anonymous-marketplace\index.html
```

### 2. Test Registration
- Click "Get Started"
- Select role (Seeker/Provider)
- Enter email and password
- Accept terms
- Click "Create Anonymous Profile"

### 3. Test Login
- Click "Login"
- Select role
- Enter email and password
- For Admin: enter admin key "admin-demo-key"
- Click "Continue"

### 4. Test Chat (Real-time with Socket.IO)
- Login as Provider
- Go to "Find Talent"
- Find a Seeker
- Click "💬 Chat" button
- Type and send messages
- Messages should appear in real-time

### 5. Test Admin Panel
- Login as Admin
- Email: admin@proofhire.local
- Password: admin123
- Admin Key: admin-demo-key
- View Users, Proofs, Projects tables
- Send email to users

## Socket.IO Chat Testing

### Client Connection
The frontend automatically connects: `io('http://localhost:3001')`

### Event Flow
1. User joins chat: `socket.emit('join-chat', {...})`
2. User sends message: `socket.emit('send-message', {...})`
3. Server broadcasts: `io.to(room).emit('new-message', {...})`
4. Frontend receives: `socket.on('new-message', (data) => {...})`

### Check Connection
In browser console:
```javascript
console.log(socket.connected)  // Should be true
console.log(socket.id)          // Should show socket ID
```

## Error Scenarios to Test

### Invalid Credentials
```powershell
$body = @{
    email = "seeker1@test.com"
    password = "wrongpassword"
} | ConvertTo-Json

Invoke-WebRequest -Uri http://localhost:3001/api/login `
    -Method POST `
    -Headers @{"Content-Type"="application/json"} `
    -Body $body
```
Expected: 401 Unauthorized

### Duplicate Email
```powershell
# Try registering with same email twice
```
Expected: 409 Conflict - Email already registered

### Missing Required Fields
```powershell
$body = @{
    email = "test@test.com"
    password = $null
    role = "seeker"
} | ConvertTo-Json

Invoke-WebRequest -Uri http://localhost:3001/api/register `
    -Method POST `
    -Headers @{"Content-Type"="application/json"} `
    -Body $body
```
Expected: 400 Bad Request - Missing required fields

## Notes
- All passwords are hashed with bcrypt (10 salt rounds)
- Email uniqueness is enforced at database level
- Admin endpoints require admin_key parameter
- Chat messages are stored in database and persisted
- Socket.IO handles real-time communication
- Payments endpoint requires Stripe API keys (configured in .env)
