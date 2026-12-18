/* WebPresenter Pro — Warta GKIN HUB read-only data integration and presentation builder. */

function buildWartaPresentationPages(mode, selectedDate) {
        const content = gkinhubWartaContent || {};
        const report = gkinhubWartaImport || {};
        const pages = [];
        const churchName = gkinhubChurchName || currentChurchName || 'Gereja';
        const monthLabel = selectedDate.slice(0, 7);
        const financeMonth = mode === 'bulanan' ? (gkinhubFinanceMonth || monthLabel) : monthLabel;
        const page = (title, sections, preview) => {
            pages.push({ title, sections, preview: String(preview || title) });
        };
        const paragraphSection = (title, text) => ({
            type: 'paragraph',
            title,
            text: String(text || '').trim()
        });
        const tableSection = (title, columns, rows, columnWidths) => ({
            type: 'table',
            title,
            columns: columns.map(value => String(value)),
            rows: rows.map(row => row.map(value => String(value == null ? '' : value))),
            columnWidths: Array.isArray(columnWidths) ? columnWidths : null
        });
        const addTablePages = (title, columns, rows, rowsPerPage, columnWidths, sectionTitle) => {
            const pageRows = rows.length ? rows : [columns.map((_, index) =>
                index === 0 ? '-' : (index === 1 ? 'Belum ada data pada periode ini.' : '')
            )];
            for (let offset = 0; offset < pageRows.length; offset += rowsPerPage) {
                const chunk = pageRows.slice(offset, offset + rowsPerPage);
                const part = Math.floor(offset / rowsPerPage) + 1;
                page(`${title}${pageRows.length > rowsPerPage ? ` · ${part}` : ''}`, [
                    tableSection(sectionTitle || title, columns, chunk, columnWidths)
                ], chunk.slice(0, 3).map(row => row.join(' · ')).join('\n'));
            }
        };
        const addParagraphPages = (title, text) => {
            const lines = [];
            String(text || '').split(/\r?\n/).forEach(originalLine => {
                const words = originalLine.trim().split(/\s+/).filter(Boolean);
                if (!words.length) {
                    lines.push('');
                    return;
                }
                let line = '';
                words.forEach(word => {
                    if (line && `${line} ${word}`.length > 92) {
                        lines.push(line);
                        line = word;
                    } else {
                        line = line ? `${line} ${word}` : word;
                    }
                });
                if (line) lines.push(line);
            });
            if (!lines.some(line => line.trim())) return;
            const linesPerPage = 8;
            for (let offset = 0; offset < lines.length; offset += linesPerPage) {
                const chunk = lines.slice(offset, offset + linesPerPage).join('\n');
                const part = Math.floor(offset / linesPerPage) + 1;
                page(`${title}${lines.length > linesPerPage ? ` · ${part}` : ''}`, [
                    paragraphSection(title, chunk)
                ], chunk);
            }
        };
        const dateLabel = value => {
            const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
            return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value || '-');
        };
        const periodLabel = mode === 'mingguan'
            ? `${wartaShiftDate(selectedDate, -7)} s/d ${selectedDate}`
            : `${selectedDate.slice(0, 7)} · laporan keuangan ${financeMonth}`;
        const opening = 'Kami mengucapkan selamat datang bagi Bapak/Ibu/Saudara yang pertama kali datang dalam ibadah. Kami sangat senang jika dapat bergabung kembali dalam ibadah-ibadah berikutnya. Tuhan memberkati.';
        page(`Warta Jemaat · ${churchName}`, [
            paragraphSection('WARTA JEMAAT', `${churchName.toUpperCase()}\nPeriode: ${periodLabel}\n\n${opening}`)
        ], `${churchName} · ${periodLabel}`);

        const schedules = gkinhubJadwal.slice().sort((a, b) => String(a.tanggal || '').localeCompare(String(b.tanggal || '')));
        const scheduleRows = schedules.map(item => {
            const details = [
                item.pelayanFirman ? `PF: ${item.pelayanFirman}` : '',
                item.worshipLeader ? `WL: ${item.worshipLeader}` : '',
                [item.singer1, item.singer2].filter(Boolean).join(' / ') ? `Singer: ${[item.singer1, item.singer2].filter(Boolean).join(' / ')}` : '',
                item.pemusik ? `Pemusik: ${item.pemusik}` : '',
                item.usher ? `Usher: ${item.usher}` : '',
                item.tuanRumah ? `Tempat: ${item.tuanRumah}` : '',
                item.bentuk ? `Bentuk: ${item.bentuk}` : ''
            ].filter(Boolean).join(' · ');
            return [
                dateLabel(item.tanggal).slice(0, 5),
                item.waktu || '-',
                item.kegiatan || 'Kegiatan gereja',
                details || '-'
            ];
        });
        const longestScheduleDetail = scheduleRows.reduce((longest, row) => Math.max(longest, row[3].length), 0);
        const scheduleRowsPerPage = longestScheduleDetail > 110 ? 1 : (longestScheduleDetail > 70 ? 2 : 3);
        addTablePages('Jadwal Pelayanan', ['Tanggal', 'Waktu', 'Kegiatan', 'Pelayan / Keterangan'], scheduleRows, scheduleRowsPerPage, [14, 14, 24, 48]);

        const transactions = gkinhubTransactions.slice().sort((a, b) =>
            String(a.tanggal || '').localeCompare(String(b.tanggal || ''))
        );
        const totals = transactions.reduce((sum, item) => {
            const amount = Number(item.nominal) || 0;
            if (item.jenis === 'Pemasukan') sum.income += amount;
            if (item.jenis === 'Pengeluaran') sum.expense += amount;
            return sum;
        }, { income: 0, expense: 0 });
        const deficitCarry = mode === 'bulanan' ? Number(content.devisitBulanLalu) || 0 : 0;
        const totalsByCategory = {};
        transactions.forEach(item => {
            const type = item.jenis === 'Pengeluaran' ? 'Pengeluaran' : 'Pemasukan';
            const category = String(item.kategori || 'Lain-lain');
            const key = `${type}|${category}`;
            totalsByCategory[key] = (totalsByCategory[key] || 0) + (Number(item.nominal) || 0);
        });
        const summaryRows = Object.entries(totalsByCategory)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([key, amount]) => {
                const [type, category] = key.split('|');
                return [type, category, formatRupiahWarta(amount)];
            });
        summaryRows.push(['TOTAL', 'Pemasukan', formatRupiahWarta(totals.income)]);
        summaryRows.push(['TOTAL', 'Pengeluaran', formatRupiahWarta(totals.expense + deficitCarry)]);
        if (deficitCarry > 0) summaryRows.push(['Defisit bawaan', '', formatRupiahWarta(deficitCarry)]);
        const netBalance = totals.income - totals.expense - deficitCarry;
        summaryRows.push([netBalance < 0 ? 'DEFISIT' : 'SALDO AKHIR', '', formatRupiahWarta(Math.abs(netBalance))]);
        const financeTitle = mode === 'bulanan' ? `Ringkasan Keuangan · ${financeMonth}` : 'Ringkasan Persembahan Sepekan';
        addTablePages(financeTitle, ['Jenis', 'Kategori', 'Jumlah'], summaryRows, 5, [27, 43, 30], 'Ringkasan Pemasukan dan Pengeluaran');

        const transactionRows = transactions.map(item => [
            dateLabel(item.tanggal).slice(0, 5),
            Number(item.attendance) > 0 ? String(item.attendance) : '-',
            item.jenis === 'Pengeluaran' ? 'Keluar' : 'Masuk',
            item.rincian || item.kategori || '-',
            formatRupiahWarta(item.nominal)
        ]);
        const longestTransactionDetail = transactionRows.reduce((longest, row) => Math.max(longest, row[3].length), 0);
        const transactionsPerPage = longestTransactionDetail > 140 ? 1 : (longestTransactionDetail > 75 ? 2 : 3);
        addTablePages(mode === 'bulanan' ? 'Rincian Transaksi Keuangan' : 'Rincian Persembahan Sepekan',
            ['Tgl', 'Hadir', 'Jenis', 'Uraian / Kanal', 'Jumlah'], transactionRows, transactionsPerPage, [11, 8, 13, 52, 16]);

        if (content.pengumuman) addParagraphPages('Pengumuman Jemaat', content.pengumuman);
        if (mode === 'bulanan' && content.ulangTahun) addParagraphPages('Ulang Tahun Jemaat', content.ulangTahun);
        if (content.pokokDoa) addParagraphPages('Pokok-Pokok Doa', content.pokokDoa);

        const notes = report.notes || {};
        const noteSections = Object.entries(notes)
            .filter(([, value]) => String(value || '').trim())
            .map(([key, value]) => paragraphSection(`Catatan ${key}`, value));
        noteSections.forEach(section => addParagraphPages(section.title, section.text));

        const emeritusRows = (Array.isArray(report.emeritusEntries) ? report.emeritusEntries : []).map(item => [
            item.name || 'Tanpa nama',
            formatRupiahWarta(item.emeritus),
            formatRupiahWarta(item.g1000)
        ]);
        if (emeritusRows.length) addTablePages('Dana Emeritus & Gerakan 1000', ['Nama', 'Emeritus', 'G 1.000'], emeritusRows, 4, [42, 29, 29]);

        const specialFunds = Array.isArray(report.specialFunds) ? report.specialFunds : [];
        specialFunds.forEach((fund, index) => {
            const rows = [];
            (Array.isArray(fund.incomes) ? fund.incomes : []).forEach(item => rows.push([
                'Pemasukan',
                item.name || 'Tanpa nama',
                `${item.itemNote ? `${item.itemNote}: ` : ''}${formatRupiahWarta(item.amount)}`
            ]));
            (Array.isArray(fund.expenses) ? fund.expenses : []).forEach(item => rows.push([
                'Pengeluaran',
                item.description || 'Pengeluaran',
                formatRupiahWarta(item.amount)
            ]));
            rows.push(['Saldo / Defisit', '', formatRupiahWarta(fund.reportedBalanceOrDeficit)]);
            addTablePages(`Dana Khusus ${index + 1} · ${fund.title || 'Kegiatan'}`, ['Jenis', 'Uraian', 'Jumlah'], rows, 3, [24, 48, 28]);
        });

        return pages.map((item, index) => ({
            ...item,
            pageNumber: index + 1,
            totalPages: pages.length
        }));
    }

    function renderWartaPage(target, page) {
        if (!target || !page) return;
        target.replaceChildren();
        const sheet = document.createElement('div');
        sheet.style.cssText = 'position:absolute;inset:2%;box-sizing:border-box;background:#fff;color:#111827;padding:2.5%;display:flex;flex-direction:column;gap:1.2%;overflow:hidden;text-align:left;text-transform:none;letter-spacing:normal;font-family:Georgia,"Times New Roman",serif;font-size:clamp(28px,4vh,44px);font-weight:400;line-height:1.2;text-shadow:none;box-shadow:0 2px 18px rgba(0,0,0,.25);';
        const heading = document.createElement('div');
        heading.style.cssText = 'flex:0 0 auto;text-align:center;border-bottom:1px solid #166534;padding-bottom:1.2%;';
        const title = document.createElement('div');
        title.textContent = 'WARTA JEMAAT';
        title.style.cssText = 'font-weight:700;font-size:1.35em;letter-spacing:.04em;';
        const subtitle = document.createElement('div');
        subtitle.textContent = String(page.title || '');
        subtitle.style.cssText = 'font-weight:700;font-size:1.05em;margin-top:.25em;';
        heading.append(title, subtitle);
        sheet.appendChild(heading);

        const body = document.createElement('div');
        body.style.cssText = 'flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:1.1%;';
        (Array.isArray(page.sections) ? page.sections : []).forEach(section => {
            const sectionEl = document.createElement('section');
            sectionEl.style.cssText = 'min-height:0;overflow:hidden;';
            if (section.title) {
                const sectionTitle = document.createElement('div');
                sectionTitle.textContent = section.title;
                sectionTitle.style.cssText = 'font-weight:700;color:#14532d;margin-bottom:.35em;border-bottom:1px solid #d1d5db;padding-bottom:.2em;';
                sectionEl.appendChild(sectionTitle);
            }
            if (section.type === 'table') {
                const table = document.createElement('table');
                table.style.cssText = 'width:100%;border-collapse:collapse;table-layout:fixed;font-size:1em;line-height:1.2;';
                if (Array.isArray(section.columnWidths) && section.columnWidths.length === (section.columns || []).length) {
                    const colgroup = document.createElement('colgroup');
                    section.columnWidths.forEach(width => {
                        const col = document.createElement('col');
                        col.style.width = `${Math.max(1, Math.min(100, Number(width) || 1))}%`;
                        colgroup.appendChild(col);
                    });
                    table.appendChild(colgroup);
                }
                const thead = document.createElement('thead');
                const headerRow = document.createElement('tr');
                (section.columns || []).forEach(label => {
                    const th = document.createElement('th');
                    th.textContent = label;
                    th.style.cssText = 'border:1px solid #6b7280;background:#fef3c7;padding:.2em;text-align:center;word-break:normal;overflow-wrap:break-word;';
                    headerRow.appendChild(th);
                });
                thead.appendChild(headerRow);
                table.appendChild(thead);
                const tbody = document.createElement('tbody');
                (section.rows || []).forEach(row => {
                    const tr = document.createElement('tr');
                    row.forEach(value => {
                        const td = document.createElement('td');
                        td.textContent = String(value == null ? '' : value);
                        td.style.cssText = 'border:1px solid #9ca3af;padding:.2em;vertical-align:top;word-break:normal;overflow-wrap:break-word;';
                        tr.appendChild(td);
                    });
                    tbody.appendChild(tr);
                });
                table.appendChild(tbody);
                sectionEl.appendChild(table);
            } else {
                const text = document.createElement('div');
                text.textContent = String(section.text || '');
                text.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;';
                sectionEl.appendChild(text);
            }
            body.appendChild(sectionEl);
        });
        sheet.appendChild(body);
        const footer = document.createElement('div');
        footer.textContent = `${page.pageNumber || ''} / ${page.totalPages || ''}`;
        footer.style.cssText = 'flex:0 0 auto;text-align:right;border-top:1px solid #d1d5db;padding-top:.4em;font-size:.8em;color:#4b5563;';
        sheet.appendChild(footer);
        target.appendChild(sheet);
    }

    function wartaLocalDateString(date) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    function wartaShiftDate(dateString, offsetDays) {
        const [year, month, day] = String(dateString).split('-').map(Number);
        const value = new Date(year, month - 1, day);
        value.setDate(value.getDate() + offsetDays);
        return wartaLocalDateString(value);
    }

    function formatRupiahWarta(value) {
        return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value) || 0);
    }

    function wartaPermissionReady() {
        return Boolean(currentGkinhubProfile && activeGerejaId && gkinhubUserHasPermission(currentGkinhubProfile, 'warta.view') && gkinhubUserHasPermission(currentGkinhubProfile, 'reports.view'));
    }

    async function syncWartaFromGkinHub() {
        const container = document.getElementById('warta-list-container');
        const badge = document.getElementById('warta-church-badge');
        const status = document.getElementById('warta-sync-status');
        const dateInput = document.getElementById('warta-date-input');
        const mode = document.getElementById('warta-mode-select')?.value || 'mingguan';
        if (dateInput && !dateInput.value) dateInput.value = wartaLocalDateString(new Date());

        if (!firebaseActive || !currentUser) {
            showToast('Login Diperlukan', 'Masuk menggunakan akun GKIN HUB terlebih dahulu.', 'warning');
            return;
        }
        if (container) container.innerHTML = '<div class="text-center py-8 text-sky-400 text-xs animate-pulse">Membaca data Warta dari Firestore GKIN HUB...</div>';
        if (status) status.textContent = 'Memeriksa periode dan hak akses Firestore...';

        try {
            const selectedDate = dateInput?.value || wartaLocalDateString(new Date());
            const profileSnapshot = await getGkinhubFirestore().collection('users').doc(currentUser.uid).get();
            if (!profileSnapshot.exists) throw new Error('Profil GKIN HUB belum terdaftar untuk akun ini.');
            currentGkinhubProfile = { uid: currentUser.uid, ...(profileSnapshot.data() || {}) };
            activeGerejaId = currentGkinhubProfile.gerejaId || '';
            if (!activeGerejaId || (currentGkinhubProfile.status && currentGkinhubProfile.status !== 'Aktif')) throw new Error('Profil gereja tidak aktif atau belum memiliki gerejaId.');
            if (!gkinhubUserHasPermission(currentGkinhubProfile, 'warta.view')) throw new Error('Role akun Anda belum memiliki izin warta.view.');
            if (!gkinhubUserHasPermission(currentGkinhubProfile, 'reports.view')) throw new Error('Pembacaan laporan keuangan melalui Warta memerlukan izin reports.view. Minta Administrator mengaktifkannya pada role Anda.');
            const [year, month] = selectedDate.split('-').map(Number);
            const prevMonth = new Date(year, month - 2, 1);
            const financeMonth = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}`;
            const financeStart = `${financeMonth}-01`;
            const financeEnd = wartaLocalDateString(new Date(prevMonth.getFullYear(), prevMonth.getMonth() + 1, 0));
            const churchRef = getGkinhubFirestore().collection('churches').doc(activeGerejaId);

            let transactionStart, transactionEnd, scheduleStart, scheduleEnd, scheduleEndInclusive = false;
            if (mode === 'mingguan') {
                transactionStart = wartaShiftDate(selectedDate, -7);
                transactionEnd = selectedDate;
                scheduleStart = selectedDate;
                scheduleEnd = wartaShiftDate(selectedDate, 7);
            } else {
                transactionStart = financeStart;
                transactionEnd = financeEnd;
                scheduleStart = `${selectedDate.slice(0, 7)}-01`;
                scheduleEnd = wartaLocalDateString(new Date(year, month, 7));
                scheduleEndInclusive = true;
            }

            let txQuery = churchRef.collection('transactions').where('tanggal', '>=', transactionStart).where('tanggal', '<=', transactionEnd);
            if (mode === 'mingguan') txQuery = churchRef.collection('transactions').where('tanggal', '>', transactionStart).where('tanggal', '<=', transactionEnd);
            const scheduleQuery = scheduleEndInclusive
                ? churchRef.collection('jadwal').where('tanggal', '>=', scheduleStart).where('tanggal', '<=', scheduleEnd)
                : churchRef.collection('jadwal').where('tanggal', '>=', scheduleStart).where('tanggal', '<', scheduleEnd);
            const contentId = mode === 'bulanan' ? `bulanan_${selectedDate.slice(0, 7)}` : `mingguan_${selectedDate}`;
            const contentRequests = [txQuery.get(), scheduleQuery.get(), churchRef.collection('wartaContent').doc(contentId).get()];
            if (mode === 'bulanan') contentRequests.push(churchRef.collection('wartaImports').doc(financeMonth).get());
            const results = await Promise.all(contentRequests);
            const txSnapshot = results[0];
            const scheduleSnapshot = results[1];
            const contentSnapshot = results[2];
            const importSnapshot = mode === 'bulanan' ? results[3] : null;

            gkinhubTransactions = txSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            gkinhubJadwal = scheduleSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            gkinhubWartaContent = contentSnapshot.exists ? (contentSnapshot.data() || {}) : null;
            gkinhubWartaImport = importSnapshot && importSnapshot.exists ? (importSnapshot.data() || {}) : null;
            gkinhubFinanceMonth = financeMonth;

            const churchSnapshot = await churchRef.get();
            gkinhubChurchName = churchSnapshot.exists ? (churchSnapshot.data().namaGereja || activeGerejaId) : activeGerejaId;
            if (badge) {
                badge.textContent = gkinhubChurchName;
                badge.className = 'text-[9px] font-mono bg-emerald-950/70 px-2 py-0.5 rounded border border-emerald-800 text-emerald-300 truncate';
            }
            renderWartaItemsList();
            const periodLabel = mode === 'mingguan' ? `${transactionStart} s/d ${transactionEnd}` : `${financeStart} s/d ${financeEnd}`;
            if (status) status.textContent = `${gkinhubTransactions.length} transaksi dan ${gkinhubJadwal.length} jadwal dimuat · periode ${periodLabel}. Data hanya dibaca, tidak diubah.`;
            showToast('Sinkronisasi Warta Berhasil', `Data ${gkinhubChurchName} berhasil dimuat dari Firestore.`, 'success');
        } catch (error) {
            console.error('Gagal membaca Warta GKIN HUB:', error);
            if (container) {
                container.innerHTML = '';
                const message = document.createElement('div');
                message.className = 'p-3 bg-rose-950/30 border border-rose-800 rounded-lg text-rose-300 text-[11px]';
                message.textContent = error.message || 'Firestore gagal membaca data Warta.';
                container.appendChild(message);
            }
            if (status) status.textContent = 'Sinkronisasi gagal. Periksa jaringan dan Firestore Rules untuk profil, jadwal, transaksi, wartaImports, dan wartaContent.';
            showToast('Gagal Sinkronisasi', error.message || 'Firestore menolak permintaan.', 'error');
        }
    }

    function renderWartaItemsList() {
        const container = document.getElementById('warta-list-container');
        const mode = document.getElementById('warta-mode-select')?.value || 'mingguan';
        const selectedDate = document.getElementById('warta-date-input')?.value || wartaLocalDateString(new Date());
        if (!container) return;
        if (!activeGerejaId) return;
        if (!gkinhubTransactions.length && !gkinhubJadwal.length && !gkinhubWartaContent && !gkinhubWartaImport) {
            container.innerHTML = '<div class="text-center py-8 text-gray-500 text-[11px]">Belum ada data Warta pada periode ini. Klik Sinkronkan untuk memuat ulang.</div>';
            generatedWartaSections = [];
            generatedWartaPages = [];
            return;
        }

        const sections = [];
        const addSection = (header, text) => {
            const clean = String(text || '').trim();
            if (clean) sections.push({ header, text: clean });
        };
        const content = gkinhubWartaContent || {};
        const churchName = gkinhubChurchName || currentChurchName || 'Gereja';
        addSection('Warta Jemaat · Pembuka', `WARTA JEMAAT\n${churchName.toUpperCase()}\nTanggal: ${selectedDate}\nFormat: ${mode === 'mingguan' ? 'Mingguan' : 'Bulanan'}`);
        addSection('Pengumuman Jemaat', content.pengumuman || 'Belum ada pengumuman yang disimpan di GKIN HUB untuk tanggal/periode ini.');
        addSection('Pokok-Pokok Doa', content.pokokDoa || 'Belum ada pokok doa yang disimpan di GKIN HUB untuk tanggal/periode ini.');
        if (mode === 'bulanan') addSection('Ulang Tahun Jemaat', content.ulangTahun || 'Belum ada daftar ulang tahun yang disimpan di GKIN HUB untuk bulan ini.');

        const formatScheduleLine = item => {
            const day = String(item.tanggal || '');
            const dateLabel = day.length >= 10 ? `${day.slice(8,10)}/${day.slice(5,7)}/${day.slice(0,4)}` : day;
            const singers = [item.singer1, item.singer2].filter(Boolean).join(' / ');
            const details = [item.waktu ? `${item.waktu} WIB` : '', item.pelayanFirman ? `PF: ${item.pelayanFirman}` : '', item.worshipLeader ? `WL: ${item.worshipLeader}` : '', singers ? `Singer: ${singers}` : '', item.pemusik ? `Pemusik: ${item.pemusik}` : '', item.usher ? `Usher: ${item.usher}` : '', item.tuanRumah ? `Tempat: ${item.tuanRumah}` : '', item.bentuk ? `Bentuk: ${item.bentuk}` : ''].filter(Boolean).join(' | ');
            return `${dateLabel} · ${item.kegiatan || 'Kegiatan gereja'}${details ? `\n${details}` : ''}`;
        };
        const schedules = [...gkinhubJadwal].sort((a,b) => String(a.tanggal || '').localeCompare(String(b.tanggal || '')));
        if (schedules.length) {
            if (mode === 'mingguan') {
                for (let i=0; i<schedules.length; i+=5) addSection(`Jadwal Pelayanan Sepekan · ${Math.floor(i/5)+1}`, schedules.slice(i,i+5).map(formatScheduleLine).join('\n\n'));
            } else {
                const grouped = {};
                schedules.forEach(item => {
                    const key = item.kegiatan || 'Kegiatan Gereja';
                    if (!grouped[key]) grouped[key] = [];
                    grouped[key].push(formatScheduleLine(item));
                });
                Object.entries(grouped).forEach(([name, lines]) => {
                    for (let i=0; i<lines.length; i+=7) addSection(`Jadwal Bulanan · ${name} · ${Math.floor(i/7)+1}`, lines.slice(i,i+7).join('\n\n'));
                });
            }
        } else addSection('Jadwal Pelayanan', 'Belum ada jadwal pelayanan pada periode yang dipilih.');

        const income = gkinhubTransactions.filter(tx => tx.jenis === 'Pemasukan');
        const expenses = gkinhubTransactions.filter(tx => tx.jenis === 'Pengeluaran');
        const sum = rows => rows.reduce((total, item) => total + (Number(item.nominal) || 0), 0);
        const totalIncome = sum(income);
        const totalExpense = sum(expenses);
        const net = totalIncome - totalExpense;
        const groupBy = (rows, field) => {
            const grouped = {};
            rows.forEach(item => {
                const key = String(item[field] || 'Lain-lain');
                grouped[key] = (grouped[key] || 0) + (Number(item.nominal) || 0);
            });
            return Object.entries(grouped).sort((a,b) => b[1]-a[1]);
        };
        if (mode === 'mingguan') {
            const incomeLines = groupBy(income, 'rincian').map(([name, amount]) => `${name}: ${formatRupiahWarta(amount)}`);
            addSection('Persembahan Sepekan', `Periode ${wartaShiftDate(selectedDate,-7)} s/d ${selectedDate}\n${incomeLines.length ? incomeLines.join('\n') : 'Belum ada pemasukan pada periode ini.'}\n\nTOTAL PEMASUKAN: ${formatRupiahWarta(totalIncome)}`);
        } else {
            const financeMonth = gkinhubWartaImport?.reportMonth || gkinhubFinanceMonth || selectedDate.slice(0,7);
            const manualDeficit = Number(gkinhubWartaContent?.devisitBulanLalu) || 0;
            const totalExpenseWarta = totalExpense + manualDeficit;
            const automaticDeficit = Math.max(0, totalExpenseWarta - totalIncome);
            const deficitShown = manualDeficit > 0 ? manualDeficit : automaticDeficit;
            const netWarta = totalIncome - totalExpenseWarta;
            const incomeLines = groupBy(income, 'kategori').map(([name, amount]) => `${name}: ${formatRupiahWarta(amount)}`);
            const expenseLines = expenses.slice().sort((a,b)=>String(a.tanggal||'').localeCompare(String(b.tanggal||''))).map(item => `${item.tanggal || ''} · ${item.rincian || 'Pengeluaran'}: ${formatRupiahWarta(item.nominal)}`);
            addSection(`Laporan Keuangan Bulanan · ${financeMonth}`, `TOTAL PEMASUKAN: ${formatRupiahWarta(totalIncome)}\nTOTAL PENGELUARAN: ${formatRupiahWarta(totalExpenseWarta)}${manualDeficit > 0 ? ` (termasuk defisit bawaan ${formatRupiahWarta(manualDeficit)})` : ''}\n${netWarta >= 0 ? 'SALDO BERSIH' : 'DEFISIT BERSIH'}: ${formatRupiahWarta(Math.abs(netWarta))}\nDEFISIT TERCATAT: ${formatRupiahWarta(deficitShown)}\n\nRINCIAN PEMASUKAN MENURUT KATEGORI\n${incomeLines.length ? incomeLines.join('\n') : 'Tidak ada pemasukan.'}`);

            const getServiceKey = value => {
                const text = String(value || '').toLowerCase();
                if (text.includes('iru') || text.includes('ibadah raya') || text.includes('raya umum')) return 'Ibadah Raya Umum';
                if (text.includes('sm berdoa') || text.includes('sekolah minggu berdoa')) return 'Sekolah Minggu Berdoa';
                if (text.includes('remaja') || text.includes('pemuda')) return 'Remaja & Pemuda';
                if (text.includes('komsel') || text.includes('komunitas sel')) return 'Komsel Umum';
                if (text.includes('sekolah minggu')) return 'Sekolah Minggu';
                return '';
            };
            const getChannelKey = value => {
                const match = String(value || '').match(/\(([^)]+)\)\s*$/);
                const text = String(match ? match[1] : 'Kantong').toLowerCase();
                if (text.includes('perpuluhan')) return 'Perpuluhan';
                if (text.includes('syukur')) return 'Syukur';
                if (text.includes('qris')) return 'QRIS';
                if (text.includes('emeritus')) return 'Emeritus';
                if (text.includes('gerakan') || text.includes('g 1000') || text.includes('g1.000')) return 'Gerakan 1000';
                if (text.includes('lain')) return 'Lain-lain';
                return 'Kantong';
            };
            const channelNames = ['Kantong','Perpuluhan','Syukur','QRIS','Emeritus','Gerakan 1000','Lain-lain'];
            const serviceGroups = {};
            income.forEach(item => {
                const service = getServiceKey(item.rincian);
                if (!service) return;
                const date = String(item.tanggal || '');
                if (!serviceGroups[service]) serviceGroups[service] = {};
                if (!serviceGroups[service][date]) serviceGroups[service][date] = { attendance: 0, channels: Object.fromEntries(channelNames.map(name => [name,0])) };
                const row = serviceGroups[service][date];
                const channel = getChannelKey(item.rincian);
                row.channels[channel] += Number(item.nominal) || 0;
                row.attendance = Math.max(row.attendance, Number(item.attendance) || 0);
            });
            Object.entries(serviceGroups).forEach(([service, rowsByDate]) => {
                const rows = Object.entries(rowsByDate).sort((a,b)=>a[0].localeCompare(b[0]));
                const lines = rows.map(([date,row]) => {
                    const amounts = channelNames.filter(name => row.channels[name] > 0).map(name => `${name}: ${formatRupiahWarta(row.channels[name])}`);
                    return `${date} · Hadir: ${row.attendance || '-'}${amounts.length ? `\n${amounts.join(' | ')}` : ''}`;
                });
                const totals = channelNames.map(name => [name, rows.reduce((sum,entry)=>sum+(Number(entry[1].channels[name])||0),0)]).filter(([,amount])=>amount>0).map(([name,amount])=>`${name}: ${formatRupiahWarta(amount)}`);
                addSection(`Rincian Persembahan · ${service}`, `${lines.join('\n\n')}\n\nTOTAL MENURUT JENIS\n${totals.join('\n')}`);
            });

            if (expenseLines.length) addSection('Rincian Pengeluaran Bulanan', expenseLines.join('\n'));
            const notes = gkinhubWartaImport?.notes || {};
            const noteLines = [notes.syukur ? `Persembahan Syukur: ${notes.syukur}` : '', notes.perpuluhan ? `Perpuluhan: ${notes.perpuluhan}` : '', notes.lainLain ? `Lain-lain: ${notes.lainLain}` : ''].filter(Boolean);
            if (noteLines.length) addSection('Catatan Rincian Pemberi', noteLines.join('\n'));
            const emeritus = Array.isArray(gkinhubWartaImport?.emeritusEntries) ? gkinhubWartaImport.emeritusEntries : [];
            if (emeritus.length) addSection('Dana Emeritus dan Gerakan 1000', `${emeritus.map(item => `${item.name || 'Tanpa nama'} · Emeritus: ${formatRupiahWarta(item.emeritus)} · G 1.000: ${formatRupiahWarta(item.g1000)}`).join('\n')}\n\nTOTAL EMERITUS: ${formatRupiahWarta(emeritus.reduce((sum,item)=>sum+(Number(item.emeritus)||0),0))}\nTOTAL G 1.000: ${formatRupiahWarta(emeritus.reduce((sum,item)=>sum+(Number(item.g1000)||0),0))}`);
            const specialFunds = Array.isArray(gkinhubWartaImport?.specialFunds) ? gkinhubWartaImport.specialFunds : [];
            specialFunds.forEach((fund,index) => {
                const lines = [`${fund.title || `Dana Khusus ${index+1}`}`];
                (fund.incomes || []).forEach(item => lines.push(`Pemasukan · ${item.name || 'Tanpa nama'}${item.itemNote ? ` (${item.itemNote})` : ''}: ${formatRupiahWarta(item.amount)}`));
                (fund.expenses || []).forEach(item => lines.push(`Pengeluaran · ${item.description || 'Pengeluaran'}: ${formatRupiahWarta(item.amount)}`));
                lines.push(`Saldo/Defisit dilaporkan: ${formatRupiahWarta(fund.reportedBalanceOrDeficit)}`);
                addSection(`Dana Sukarela / Kepanitiaan Khusus · ${index+1}`, lines.join('\n'));
            });
        }

        generatedWartaPages = buildWartaPresentationPages(mode, selectedDate);
        generatedWartaSections = generatedWartaPages.map(page => ({
            header: page.title,
            text: page.preview,
            wartaPage: page
        }));
        container.innerHTML = '';
        sections.forEach((section, index) => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'w-full text-left p-2.5 bg-gray-800/40 hover:bg-emerald-950/30 border border-gray-800 hover:border-emerald-700 rounded-lg transition';
            const heading = document.createElement('div');
            heading.className = 'text-[10px] font-bold text-emerald-400 mb-1';
            heading.textContent = section.header;
            const body = document.createElement('div');
            body.className = 'text-[11px] text-gray-300 whitespace-pre-wrap line-clamp-4';
            body.textContent = section.text;
            card.append(heading, body);
            card.addEventListener('click', () => loadAllWartaToQueue(index));
            container.appendChild(card);
        });
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function loadAllWartaToQueue(startIndex = 0) {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            const remoteSlides = generatedWartaSections.map(section => ({
                label: section.header,
                text: section.text,
                wartaPage: section.wartaPage
            }));
            wppLoadRemoteQueue('announcement', `Warta Jemaat: ${gkinhubChurchName || 'GKIN HUB'}`,
                'Data dibaca dari Firestore GKIN HUB sesuai gereja dan periode terpilih.',
                remoteSlides, Math.max(0, Number(startIndex) || 0));
            return;
        }
        if (!generatedWartaSections.length) {
            showToast('Warta Belum Dimuat', 'Klik Sinkronkan terlebih dahulu untuk membaca data Warta GKIN HUB.', 'warning');
            return;
        }
        actionStates.clear = false;
        updateActionButtonsUI();
        currentMode = 'warta';
        if (typeof wppActiveQueueSourceType !== 'undefined') wppActiveQueueSourceType = '';
        activeSlides = generatedWartaSections.map(section => ({
            header: section.header,
            text: section.text,
            wartaPage: section.wartaPage
        }));
        activeSlideIndex = Math.min(Math.max(0, Number(startIndex) || 0), activeSlides.length - 1);
        const titleElement = document.getElementById('active-content-title');
        if (titleElement) {
            titleElement.textContent = '';
            const dot = document.createElement('span');
            dot.className = 'w-2 h-2 rounded-full bg-emerald-500';
            titleElement.append(dot, document.createTextNode(` Warta Jemaat: ${gkinhubChurchName || 'GKIN HUB'}`));
        }
        document.getElementById('active-content-subtitle').textContent = 'Data dibaca dari Firestore GKIN HUB sesuai gereja dan periode terpilih.';
        renderQueue();
        selectSlide(activeSlideIndex);
    }