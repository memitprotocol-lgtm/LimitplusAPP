# BOND Limit Order DApp (Monad Testnet)

แอปพลิเคชันสำหรับสร้างคำสั่งซื้อขายแบบ Limit Order บน Monad Testnet พัฒนาโดยใช้ Next.js (App Router), TypeScript, Tailwind, wagmi v2, viem v2 และ Web3Modal

## คุณสมบัติหลัก
- เชื่อมต่อกระเป๋าผ่าน Web3Modal (WalletConnect) และ wagmi v2
- ส่วนเลือกคู่เหรียญแบบสลับได้ (Sell/Buy) พร้อมรายการโทเคนตัวอย่าง
- มุมมองตลาดแสดงราคา Current และ Target พร้อมกราฟราคาขนาดย่อ
- ฟอร์มสร้างคำสั่ง Limit Order (รองรับเมื่อมีสัญญาจริงและ ABI)
- รายการคำสั่งของฉัน แสดงสถานะและยกเลิกคำสั่งได้
- รองรับการใช้งานบนหน้าจอ Mobile, Tablet และ Desktop

## เทคโนโลยีและเวอร์ชัน
- Next.js 14 (App Router)
- TypeScript 5
- Tailwind CSS 3
- wagmi v2 + viem v2
- Web3Modal v4

## โครงสร้างโฟลเดอร์
- app/app: ไฟล์ App Router เช่น `layout.tsx`, `page.tsx`, `providers.tsx`
- app/src/components: คอมโพเนนต์ UI และส่วนหลักของแอป
- app/src/lib: การตั้งค่า wagmi, helper และค่าคงที่
- app/src/abi: ไฟล์ ABI ของสัญญา (placeholder)
- app/public: ไฟล์สาธารณะ เช่น โลโก้
- app/scripts: สคริปต์ตรวจและสร้าง ABI placeholder

## การตั้งค่าเริ่มต้น
1) ติดตั้งแพ็กเกจ
```
npm install
```

2) สร้างไฟล์สภาพแวดล้อม `.env.local`
```
NEXT_PUBLIC_RPC_URL=https://testnet-rpc.monad.xyz
NEXT_PUBLIC_CHAIN_ID=10143
NEXT_PUBLIC_MANAGER_ADDRESS=
NEXT_PUBLIC_WALLETCONNECT_PID=demo-project-id
```
หมายเหตุ: สำหรับการใช้งานจริง ควรสร้าง Project ID จาก WalletConnect Cloud และแทนที่ค่า demo

3) รันโหมดพัฒนา
```
npm run dev
```
แอปจะเปิดที่ http://localhost:3200

## การเชื่อมต่อเครือข่าย Monad Testnet
- RPC: https://testnet-rpc.monad.xyz
- Chain ID: 10143
- Explorer: https://testnet.monadexplorer.com
- สกุลเงิน Native: MON

กระเป๋าที่รองรับมักจะแจ้งเตือนให้สลับเครือข่ายอัตโนมัติเมื่อเชื่อมต่อ หากไม่ปรากฏ ให้เพิ่มเครือข่ายด้วยตนเองผ่านกระเป๋า

## การใช้งานเบื้องต้น
1) เปิดแอปและกด Connect Wallet
2) เลือกคู่เหรียญในส่วน Select Trading Pair (เช่น MON → USDC)
3) ระบุจำนวนและราคาที่ต้องการใน Order Form
4) ยืนยันคำสั่ง เมื่อติดตั้งสัญญาจริงและตั้งค่า ABI/ที่อยู่สัญญาแล้ว ระบบจะเรียกใช้ธุรกรรมบนเชน
5) ตรวจสอบรายการคำสั่งใน My Orders

## การเชื่อมสัญญาจริง
- ใส่ที่อยู่สัญญาในตัวแปร `NEXT_PUBLIC_MANAGER_ADDRESS`
- วางไฟล์ ABI ที่ `app/src/abi/LimitOrderManager.json`
- ปุ่ม Place/Cancel จะพร้อมใช้งานเมื่อมี ABI และที่อยู่สัญญาที่ถูกต้อง

## สคริปต์ที่ใช้บ่อย
- `npm run dev`: รันโหมดพัฒนา
- `npm run build`: สร้างไฟล์สำหรับ Production
- `npm run start`: รันในโหมด Production
- `npm run lint`: ตรวจสอบโค้ดด้วย ESLint

## หมายเหตุด้านดีไซน์
- สีพื้นหลังหลักของแอปเป็นสีฟ้าอ่อนรหัส #8fcef8
- โลโก้ BOND ใช้หัวใจแทนตัว O ตามไฟล์ `public/heart-logo.svg`
- ปุ่มและอินพุตมีขนาดสัมผัสได้อย่างน้อย 44px ตามแนวทางการเข้าถึง

## การทดสอบด้วยตนเองที่ควรผ่าน
- เชื่อมต่อและตัดการเชื่อมต่อกระเป๋าได้
- ส่วนเลือกคู่เหรียญและฟอร์มใช้งานได้บนทุกหน้าจอโดยไม่ล้น
- กราฟราคาแสดงผลโดยไม่ต้องกดแสดง
- สีและคอนทราสต์อ่านง่ายบนพื้นหลัง

## ข้อจำกัดปัจจุบัน
- ข้อมูลราคาและออเดอร์เป็นตัวอย่างเพื่อการพัฒนา ยังไม่ได้อ่านข้อมูลจริงจากสัญญา
- ต้องมีสัญญาจริงและตั้งค่า ENV/ABI เพื่อให้การส่งธุรกรรมทำงาน

## ใบอนุญาต
เผยแพร่ภายใต้สัญญาอนุญาต MIT
