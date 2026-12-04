# ระบบพัฒนาผลสัมฤทธิ์ NT ออนไลน์ ปีการศึกษา 2569
**โรงเรียนอนุบาลอุดรธานี** · สำนักงานเขตพื้นที่การศึกษาประถมศึกษาอุดรธานี เขต 1
ผู้พัฒนาเว็บ : **นายสิทธิ แก้วรอด**

- หน้าเว็บ: GitHub Pages (`/docs`) — https://sitthi2569.github.io/aud-NT-69/
- ครู/ผู้ดูแลระบบ: https://sitthi2569.github.io/aud-NT-69/?page=admin
- ฐานข้อมูล: Supabase `okbzpjrcgmdyfnvdokch` (PostgreSQL + Storage `nt-images`)

## โครงสร้าง
| ไฟล์ | หน้าที่ |
|---|---|
| `supabase/setup.sql` | สร้างตาราง, RLS, ฟังก์ชัน RPC ของนักเรียน, bucket รูปภาพ, บัญชีผู้ดูแล (รันซ้ำได้) |
| `docs/index.html` | หน้าเว็บ (นักเรียน + ผู้ดูแล) |
| `docs/assets/config.js` | URL และ anon key ของ Supabase |
| `docs/assets/api.js` | ชั้นเชื่อมต่อ Supabase |
| `docs/assets/common.js` `student.js` `admin.js` `style.css` | หน้าจอ |

## ความปลอดภัย
- นักเรียน (anon) อ่าน/เขียนตารางโดยตรงไม่ได้ ใช้ได้เฉพาะฟังก์ชัน `student_login`, `start_quiz`, `submit_quiz`, `get_my_result` — เฉลยไม่ถูกส่งไปที่เครื่องนักเรียนก่อนส่งคำตอบ และตรวจคะแนนที่ฐานข้อมูล
- ผู้ดูแลเข้าสู่ระบบด้วย Supabase Auth (`admin@nt-aud69.local`, รหัสผ่านเริ่มต้น `41010112` เปลี่ยนได้ในหน้า "ตั้งค่า") ทุกตารางเปิดสิทธิ์เฉพาะผู้ใช้ที่อยู่ในตาราง `admins`
- `config.js` ใช้เฉพาะ anon key (เปิดเผยได้) ห้ามใส่ service_role key
