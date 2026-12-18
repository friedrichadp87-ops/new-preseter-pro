
/* Bible utilities: Indonesian book aliases, indexed navigation, and safe IndexedDB conversion. */
const BIBLE_BOOK_ALIAS_GROUPS = [
 ['Kejadian','kej','gen','genesis'],['Keluaran','kel','ex','exod','exodus'],['Imamat','im','lev','leviticus'],['Bilangan','bil','num','numbers'],['Ulangan','ul','deut','deuteronomy'],['Yosua','yos','jos','joshua'],['Hakim-hakim','hak','hakim','judg','judges'],['Rut','ruth'],
 ['1 Samuel','1sam','1sm','1sa','1samuel'],['2 Samuel','2sam','2sm','2sa','2samuel'],['1 Raja-raja','1raj','1raja','1rajaraja','1raja-raja','1kgs','1kings'],['2 Raja-raja','2raj','2raja','2rajaraja','2raja-raja','2kgs','2kings'],['1 Tawarikh','1taw','1tawarikh','1chr','1chronicles'],['2 Tawarikh','2taw','2tawarikh','2chr','2chronicles'],['Ezra','ezr'],['Nehemia','neh','nehemiah'],['Ester','est','esther'],['Ayub','ayb','job'],['Mazmur','maz','mzm','ps','psalm','psalms'],['Amsal','ams','prov','proverbs'],['Pengkhotbah','pkh','pengkhot','pengkh','eccl','ecclesiastes'],['Kidung Agung','kid','kidung','kidag','sos','songofsongs'],['Yesaya','yes','isa','isaiah'],['Yeremia','yer','jer','jeremiah'],['Ratapan','rat','lam','lamentations'],['Yehezkiel','yeh','yez','ezk','ezekiel'],['Daniel','dan','daniel'],['Hosea','hos','hosea'],['Yoel','yoe','joe','joel'],['Amos','amo'],['Obaja','oba','obad','obadiah'],['Yunus','yun','jon','jonah'],['Mikha','mik','mic','micah'],['Nahum','nah'],['Habakuk','hab','hbk','habakkuk'],['Zefanya','zef','zeph','zephaniah'],['Hagai','hag','haggai'],['Zakharia','zak','zech','zechariah'],['Maleakhi','mal','malachi'],
 ['Matius','mat','matt','matthew'],['Markus','mrk','mar','mark'],['Lukas','luk','luke'],['Yohanes','yoh','yhn','joh','john'],['Kisah Para Rasul','kis','kpr','kisahrasul','acts'],['Roma','rom','rm','romans'],['1 Korintus','1kor','1korintus','1co','1cor','1corinthians'],['2 Korintus','2kor','2korintus','2co','2cor','2corinthians'],['Galatia','gal','galatians'],['Efesus','efs','ef','eph','ephesians'],['Filipi','fil','php','philippians'],['Kolose','kol','col','colossians'],['1 Tesalonika','1tes','1th','1thess','1thessalonians'],['2 Tesalonika','2tes','2th','2thess','2thessalonians'],['1 Timotius','1tim','1ti','1timothy'],['2 Timotius','2tim','2ti','2timothy'],['Titus','tit'],['Filemon','flm','filem','phm','philemon'],['Ibrani','ibr','heb','hebrews'],['Yakobus','yak','jas','james'],['1 Petrus','1pet','1ptr','1pe','1peter'],['2 Petrus','2pet','2ptr','2pe','2peter'],['1 Yohanes','1yoh','1yhn','1jn','1john'],['2 Yohanes','2yoh','2yhn','2jn','2john'],['3 Yohanes','3yoh','3yhn','3jn','3john'],['Yudas','yud','jud','jude'],['Wahyu','wah','why','rev','revelation']
];
function normalizeBibleBookSearchKey(value) {
 let key=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('id-ID').replace(/^(kitab|surat)\s*/i,'').replace(/[^a-z0-9]/g,'');
 return key.replace(/^iii(?=(yohanes|yoh|yhn|john|samuel|raja|tawarikh|korintus|tesalonika|timotius|petrus))/,'3').replace(/^ii(?=(samuel|raja|tawarikh|korintus|tesalonika|timotius|petrus|yohanes|yoh|john))/,'2').replace(/^i(?=(samuel|raja|tawarikh|korintus|tesalonika|timotius|petrus|yohanes|yoh|john))/,'1');
}
function normalizeBibleSearchText(value) {
 return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('id-ID').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
}
function buildBibleNavigationIndex(verses) {
 const index=new Map();if(!Array.isArray(verses))return index;
 verses.forEach(verse=>{const book=String(verse?.book_name||'').trim();const chapter=Number(verse?.chapter);if(!book||!Number.isInteger(chapter)||chapter<1)return;if(!index.has(book))index.set(book,new Map());const chapters=index.get(book);if(!chapters.has(chapter))chapters.set(chapter,[]);chapters.get(chapter).push(verse);});
 for(const chapters of index.values())for(const items of chapters.values())items.sort((a,b)=>{const ar=getBibleVerseRange(a),br=getBibleVerseRange(b);return (ar?.start||0)-(br?.start||0)||(ar?.end||0)-(br?.end||0);});
 return index;
}
function getBibleIndexedChapter(index,bookName,chapter){return index instanceof Map?(index.get(bookName)?.get(Number(chapter))||[]):[];}
function getBibleIndexedChapters(index,bookName){const chapters=index instanceof Map?index.get(bookName):null;return chapters?Array.from(chapters.keys()).sort((a,b)=>a-b):[];}
function resolveBibleBookName(requestedName,availableBooks) {
 const books=Array.isArray(availableBooks)?availableBooks:[];const key=normalizeBibleBookSearchKey(requestedName);if(!key)return '';
 const exact=books.find(book=>normalizeBibleBookSearchKey(book)===key);if(exact)return exact;
 let canonical='';for(const group of BIBLE_BOOK_ALIAS_GROUPS){if(group.some(alias=>normalizeBibleBookSearchKey(alias)===key)){canonical=normalizeBibleBookSearchKey(group[0]);break;}}
 if(canonical){const match=books.find(book=>normalizeBibleBookSearchKey(book)===canonical);if(match)return match;const prefixes=books.filter(book=>normalizeBibleBookSearchKey(book).startsWith(canonical));if(prefixes.length===1)return prefixes[0];}
 const prefix=books.filter(book=>normalizeBibleBookSearchKey(book).startsWith(key));return prefix.length===1?prefix[0]:'';
}
function parseBibleSearchReference(value) {
 const match=String(value||'').trim().match(/^(.+?)\s+(\d+)(?:\s*[:.]\s*(\d+)(?:\s*[-–—]\s*(\d+))?)?$/u);if(!match)return null;
 const chapter=Number(match[2]),startVerse=match[3]?Number(match[3]):null,endVerse=match[4]?Number(match[4]):startVerse;
 if(!Number.isInteger(chapter)||chapter<1)return null;if(startVerse!==null&&(!Number.isInteger(startVerse)||startVerse<1))return null;if(endVerse!==null&&(!Number.isInteger(endVerse)||endVerse<startVerse))return null;
 return {bookQuery:match[1].trim(),chapter,startVerse,endVerse};
}
function sanitizeFirestoreValuesForIndexedDB(value,seen=new WeakMap()) {
 if(value==null||typeof value!=='object')return value;if(typeof value.toMillis==='function')return value.toMillis();if(value instanceof Date)return value.getTime();
 if(typeof value.seconds==='number'){const nanos=Number(value.nanoseconds||value._nanoseconds||0);return (value.seconds*1000)+Math.floor(nanos/1000000);}
 if(seen.has(value))return seen.get(value);
 if(Array.isArray(value)){const result=[];seen.set(value,result);value.forEach(item=>result.push(sanitizeFirestoreValuesForIndexedDB(item,seen)));return result;}
 const result={};seen.set(value,result);Object.keys(value).forEach(key=>{const clean=sanitizeFirestoreValuesForIndexedDB(value[key],seen);if(typeof clean!=='function'&&clean!==undefined)result[key]=clean;});return result;
}
async function ensureBuiltinBibleTranslationsLoaded() {
 if(builtinBibleTranslationsLoadPromise)return builtinBibleTranslationsLoadPromise;
 builtinBibleTranslationsLoadPromise=(async()=>{
  const builtins=getBuiltinBibleTranslationMetadata();const merged=new Map(bibleTranslations.map(item=>[item.id,item]));
  try{await openBibleDatabase();}catch(error){console.warn('[Bible/IndexedDB] Cache tidak tersedia; TB/TM tetap dimuat ke memori.',error);}
  for(const meta of builtins){
   const existing=merged.get(meta.id)||{};let cached=null;
   if(bibleDb){try{cached=await getBibleTranslationFromIndexedDB(meta.id);}catch(error){console.warn('[Bible/IndexedDB] Cache '+meta.shortName+' gagal dibaca.',error);}}
   let data=Array.isArray(existing.data)&&existing.data.length?existing.data:(Array.isArray(cached?.data)&&cached.data.length?cached.data:null);
   if(!data){try{const file=meta.id==='indo_tm'?'./indo_tm.json':'./indo_tb.json';const response=await fetch(file,{cache:'no-cache'});if(!response.ok)throw new Error('HTTP '+response.status+' saat memuat '+file);const parsed=await response.json();data=normalizeBibleVerses(extractBibleVerseEntries(parsed));if(!data.length)throw new Error(file+' tidak berisi ayat yang valid.');}catch(error){console.error('[Bible/Repo] Gagal memuat terjemahan bawaan '+meta.shortName+'.',error);}}
   const record={...meta,...(cached||{}),...existing,data:Array.isArray(data)?data:[],verseCount:Array.isArray(data)&&data.length?data.length:Number(meta.verseCount||0),sourceFile:meta.sourceFile};
   if(Array.isArray(data)&&data.length&&bibleDb){try{await saveBibleTranslationToIndexedDB(record);}catch(error){console.warn('[Bible/IndexedDB] Cache '+meta.shortName+' tidak dapat disimpan; data tetap di memori.',error);}}
   merged.set(meta.id,record);
  }
  bibleTranslations=Array.from(merged.values()).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'id'));return bibleTranslations;
 })().catch(error=>{builtinBibleTranslationsLoadPromise=null;throw error;});
 return builtinBibleTranslationsLoadPromise;
}


    function refreshAssistantBibleTranslations() {
        const workspace = document.getElementById('assistant-workspace');
        if (!workspace || workspace.classList.contains('hidden')) return;
        const select = document.getElementById('assistant-bible-translation');
        const status = document.getElementById('assistant-bible-status');
        if (!select) return;
        const list = Array.isArray(bibleTranslations) ? bibleTranslations : [];
        const current = assistantBibleTranslationId && list.some(item => item.id === assistantBibleTranslationId)
            ? assistantBibleTranslationId
            : (activeBibleTranslationId && list.some(item => item.id === activeBibleTranslationId) ? activeBibleTranslationId : list[0]?.id || '');
        select.innerHTML = '';
        if (!list.length) {
            const option = document.createElement('option');
            option.value = '';
            option.textContent = 'Belum ada terjemahan';
            select.appendChild(option);
            if (status) status.textContent = currentUser ? 'Belum ada terjemahan Alkitab di database bersama.' : 'Login ke Firebase untuk memuat Alkitab bersama, atau gunakan cache lokal yang tersedia.';
            document.getElementById('assistant-bible-results').innerHTML = '<div class="text-sm text-amber-400 text-center py-10">Database Alkitab belum tersedia.</div>';
            return;
        }
        list.forEach(translation => {
            const option = document.createElement('option');
            option.value = translation.id;
            option.textContent = `${translation.name || 'Terjemahan'}${translation.shortName ? ` (${translation.shortName})` : ''}`;
            select.appendChild(option);
        });
        if (current) {
            select.value = current;
            if (assistantBibleTranslationId !== current || !assistantBibleData.length) {
                assistantChangeBibleTranslation(current);
            }
        }
    }

    async function assistantChangeBibleTranslation(id) {
        const status = document.getElementById('assistant-bible-status');
        const results = document.getElementById('assistant-bible-results');
        const translation = bibleTranslations.find(item => item.id === id);
        if (!translation) return;
        const token = ++assistantBibleLoadToken;
        assistantBibleTranslationId = id;
        assistantBibleData = [];
        assistantBibleBooks = [];
        assistantBibleCurrentTestament = '';
        assistantBibleCurrentBook = '';
        assistantBibleCurrentChapter = 0;
        assistantBibleViewMode = 'testaments';
        assistantShowBibleStep('testaments');
        if (status) status.textContent = `Memuat ${translation.name || 'terjemahan Alkitab'}...`;
        if (results) results.innerHTML = '<div class="text-sm text-gray-500 text-center py-10">Sedang memuat teks Alkitab...</div>';
        try {
            const data = await loadBibleTranslationData(translation);
            if (token !== assistantBibleLoadToken) return;
            assistantBibleData = Array.isArray(data) ? data : [];
            assistantBibleBookChapterIndex = buildBibleNavigationIndex(assistantBibleData);
            assistantBibleBooks = Array.from(assistantBibleBookChapterIndex.keys());
            if (status) status.textContent = `${translation.name || 'Alkitab'} · ${assistantBibleData.length.toLocaleString('id-ID')} ayat tersedia · ${assistantBibleBooks.length} kitab`;
            assistantPopulateBibleBooks();
        } catch (error) {
            if (token !== assistantBibleLoadToken) return;
            if (status) status.textContent = `Gagal memuat Alkitab: ${error.message}`;
            if (results) results.innerHTML = '<div class="text-sm text-rose-400 text-center py-10">Teks Alkitab tidak dapat dimuat. Periksa koneksi atau sinkronisasi database.</div>';
            console.error('Ruang Alkitab WL/Pengkhotbah gagal memuat terjemahan.', error);
        }
    }

    function assistantNormalizeBibleBookName(value) { return normalizeBibleBookSearchKey(value); }
    function assistantGetBibleTestament(bookName) {
        const key=normalizeBibleBookSearchKey(bookName);
        const groupIndex=BIBLE_BOOK_ALIAS_GROUPS.findIndex(group=>group.some(name=>normalizeBibleBookSearchKey(name)===key));
        if(groupIndex>=0)return groupIndex<39?'ot':'nt';
        const index=assistantBibleBooks.indexOf(bookName);return index>=0?(index<39?'ot':'nt'):'ot';
    }

    function assistantGetTestamentLabel(testament) {
        return testament === 'nt' ? 'Perjanjian Baru' : 'Perjanjian Lama';
    }

    function assistantApplyTestamentAccent(testament, element) {
        if (!element) return;
        const isNew = testament === 'nt';
        element.classList.toggle('text-sky-300', isNew);
        element.classList.toggle('text-amber-300', !isNew);
    }

    function assistantShowBibleStep(step) {
        assistantBibleViewMode = step;
        const ids = {
            testaments: 'assistant-bible-testament-step',
            books: 'assistant-bible-book-step',
            chapters: 'assistant-bible-chapter-step',
            reader: 'assistant-bible-reader-step'
        };
        Object.entries(ids).forEach(([key, id]) => {
            document.getElementById(id)?.classList.toggle('hidden', key !== step);
        });
        const results = document.getElementById('assistant-bible-results');
        if (results) {
            results.classList.toggle('hidden', step !== 'reader' && step !== 'search');
            if (step === 'reader' || step === 'search') results.scrollTop = 0;
        }
    }

    function assistantPopulateBibleBooks() {
        assistantBibleBooks = [...new Set(assistantBibleData.map(item => item.book_name).filter(Boolean))];
        assistantBibleCurrentTestament = '';
        assistantBibleCurrentBook = '';
        assistantBibleCurrentChapter = 0;
        assistantShowBibleStep('testaments');
        const results = document.getElementById('assistant-bible-results');
        if (results) results.innerHTML = '<div class="text-sm text-gray-500 text-center py-10">Pilih Perjanjian Lama atau Perjanjian Baru untuk melihat daftar kitab.</div>';
    }

    function assistantSelectTestament(testament) {
        if (!['ot', 'nt'].includes(testament)) return;
        assistantBibleCurrentTestament = testament;
        assistantBibleCurrentBook = '';
        assistantBibleCurrentChapter = 0;
        const caption = document.getElementById('assistant-bible-books-caption');
        if (caption) {
            caption.textContent = assistantGetTestamentLabel(testament);
            assistantApplyTestamentAccent(testament, caption);
        }
        const container = document.getElementById('assistant-bible-books');
        if (!container) return;
        container.innerHTML = '';
        const books = assistantBibleBooks.filter(book => assistantGetBibleTestament(book) === testament);
        if (!books.length) {
            container.innerHTML = '<div class="col-span-full text-sm text-amber-400 py-6">Daftar kitab untuk bagian ini tidak ditemukan dalam terjemahan yang dipilih.</div>';
        }
        books.forEach(book => {
            const count = getBibleIndexedChapters(assistantBibleBookChapterIndex, book).length;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = testament === 'nt'
                ? 'min-h-14 rounded-xl border border-sky-900/80 bg-sky-950/35 px-3 py-3 text-left text-sm font-semibold text-sky-100 hover:bg-sky-900/60 hover:border-sky-500 transition'
                : 'min-h-14 rounded-xl border border-amber-900/80 bg-amber-950/30 px-3 py-3 text-left text-sm font-semibold text-amber-100 hover:bg-amber-900/50 hover:border-amber-500 transition';
            const title = document.createElement('span');
            title.className = 'block';
            title.textContent = book;
            const meta = document.createElement('span');
            meta.className = 'block text-[10px] opacity-60 mt-1';
            meta.textContent = `${count} pasal`;
            button.append(title, meta);
            button.addEventListener('click', () => assistantSelectBibleBook(book));
            container.appendChild(button);
        });
        assistantShowBibleStep('books');
        const results = document.getElementById('assistant-bible-results');
        if (results) results.innerHTML = '<div class="text-sm text-gray-500 text-center py-8">Pilih salah satu kitab untuk melihat nomor pasalnya.</div>';
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function assistantBibleBackToTestaments() {
        assistantBibleCurrentTestament = '';
        assistantBibleCurrentBook = '';
        assistantBibleCurrentChapter = 0;
        assistantShowBibleStep('testaments');
        const results = document.getElementById('assistant-bible-results');
        if (results) results.innerHTML = '<div class="text-sm text-gray-500 text-center py-8">Pilih Perjanjian Lama atau Perjanjian Baru untuk melihat daftar kitab.</div>';
    }

    function assistantSelectBibleBook(book) {
        if (!book) return;
        assistantBibleCurrentBook = book;
        assistantBibleCurrentChapter = 0;
        const label = document.getElementById('assistant-bible-selected-book');
        const caption = document.getElementById('assistant-bible-chapter-caption');
        if (label) label.textContent = book;
        if (caption) {
            caption.textContent = assistantGetTestamentLabel(assistantBibleCurrentTestament);
            assistantApplyTestamentAccent(assistantBibleCurrentTestament, caption);
        }
        const chapters = getBibleIndexedChapters(assistantBibleBookChapterIndex, book);
        const container = document.getElementById('assistant-bible-chapters');
        if (container) {
            container.innerHTML = '';
            chapters.forEach(chapter => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = assistantBibleCurrentTestament === 'nt'
                    ? 'aspect-square rounded-xl border border-sky-800 bg-sky-950/50 text-sky-100 text-base font-bold hover:bg-sky-800 hover:border-sky-400 transition'
                    : 'aspect-square rounded-xl border border-amber-800 bg-amber-950/40 text-amber-100 text-base font-bold hover:bg-amber-800 hover:border-amber-400 transition';
                button.textContent = String(chapter);
                button.setAttribute('aria-label', `Pasal ${chapter}`);
                button.addEventListener('click', () => assistantSelectBibleChapter(chapter));
                container.appendChild(button);
            });
        }
        assistantShowBibleStep('chapters');
        const results = document.getElementById('assistant-bible-results');
        if (results) results.innerHTML = '<div class="text-sm text-gray-500 text-center py-8">Pilih nomor pasal untuk membuka seluruh ayat.</div>';
    }

    function assistantBibleBackToBooks() {
        if (!assistantBibleCurrentTestament) return assistantBibleBackToTestaments();
        assistantSelectTestament(assistantBibleCurrentTestament);
    }

    function assistantSelectBibleChapter(chapter) {
        assistantBibleCurrentChapter = Number(chapter) || 0;
        const title = document.getElementById('assistant-bible-reader-title');
        const caption = document.getElementById('assistant-bible-reader-caption');
        if (title) title.textContent = `${assistantBibleCurrentBook} ${assistantBibleCurrentChapter}`;
        if (caption) {
            caption.textContent = assistantGetTestamentLabel(assistantBibleCurrentTestament);
            assistantApplyTestamentAccent(assistantBibleCurrentTestament, caption);
        }
        assistantShowBibleStep('reader');
        assistantRenderSelectedChapter();
    }

    function assistantBibleBackToChapters() {
        if (!assistantBibleCurrentBook) return assistantBibleBackToBooks();
        assistantSelectBibleBook(assistantBibleCurrentBook);
    }

    function assistantBibleBookChanged() {
        const book = document.getElementById('assistant-bible-book')?.value || '';
        if (book) assistantSelectBibleBook(book);
    }

    function assistantRenderSelectedChapter() {
        const book = assistantBibleCurrentBook;
        const chapter = assistantBibleCurrentChapter;
        if (!book || !chapter) return;
        const verses = getBibleIndexedChapter(assistantBibleBookChapterIndex, book, chapter);
        assistantRenderBibleVerses(verses);
    }

    function assistantSearchBible() {
        const query=String(document.getElementById('assistant-bible-search')?.value||'').trim();
        if(!query){if(assistantBibleViewMode==='reader')assistantRenderSelectedChapter();else{assistantShowBibleStep('testaments');const results=document.getElementById('assistant-bible-results');if(results)results.innerHTML='<div class="text-sm text-gray-500 text-center py-8">Pilih Perjanjian Lama atau Perjanjian Baru untuk mulai membaca.</div>';}return;}
        if(!assistantBibleData.length)return;
        const reference=parseBibleSearchReference(query);let matches=[];
        if(reference){const book=resolveBibleBookName(reference.bookQuery,assistantBibleBooks);if(book){const chapterVerses=getBibleIndexedChapter(assistantBibleBookChapterIndex,book,reference.chapter);matches=reference.startVerse===null?chapterVerses:chapterVerses.filter(item=>bibleVerseOverlaps(item,reference.startVerse,reference.endVerse||reference.startVerse));}}
        if(!matches.length){const normalized=normalizeBibleSearchText(query);matches=assistantBibleData.filter(item=>normalizeBibleSearchText(item.text).includes(normalized)||normalizeBibleSearchText(item.book_name).includes(normalized)).slice(0,100);}
        assistantShowBibleStep('search');assistantRenderBibleVerses(matches,true);
    }

    function assistantRenderBibleVerses(verses, isSearch = false) {
        const container = document.getElementById('assistant-bible-results');
        if (!container) return;
        container.innerHTML = '';
        if (!Array.isArray(verses) || !verses.length) {
            container.innerHTML = '<div class="text-sm text-gray-500 text-center py-10">Ayat tidak ditemukan.</div>';
            return;
        }
        const translation = bibleTranslations.find(item => item.id === assistantBibleTranslationId);
        const label = translation?.shortName || translation?.name || '';
        const testament = isSearch
            ? assistantGetBibleTestament(verses[0].book_name)
            : assistantBibleCurrentTestament;
        const accentText = testament === 'nt' ? 'text-sky-300' : 'text-amber-300';
        const accentBg = testament === 'nt' ? 'bg-sky-500/10' : 'bg-amber-500/10';
        const wrapper = document.createElement('div');
        wrapper.className = 'max-w-5xl mx-auto w-full divide-y divide-gray-800/80';
        if (isSearch) {
            const heading = document.createElement('div');
            heading.className = 'pb-3 mb-2 text-xs text-gray-400';
            heading.textContent = `Hasil pencarian · ${verses.length} ayat ditemukan`;
            wrapper.appendChild(heading);
        }
        verses.forEach(verse => {
            const row = document.createElement('article');
            row.className = 'flex items-start gap-3 md:gap-4 py-3 md:py-4';
            const number = document.createElement('span');
            number.className = `shrink-0 min-w-8 h-8 px-1 rounded-lg ${accentBg} ${accentText} flex items-center justify-center text-xs font-extrabold`;
            number.textContent = String(verse.verse);
            number.title = `${verse.book_name} ${verse.chapter}:${verse.verse}`;
            const text = document.createElement('p');
            text.className = 'min-w-0 flex-1 text-[16px] sm:text-lg md:text-xl leading-relaxed text-gray-100';
            text.textContent = verse.text;
            row.append(number, text);
            wrapper.appendChild(row);
        });
        if (label) {
            const footer = document.createElement('div');
            footer.className = 'pt-4 text-[10px] text-gray-500 text-right';
            footer.textContent = `Terjemahan: ${label}`;
            wrapper.appendChild(footer);
        }
        container.appendChild(wrapper);
        container.scrollTop = 0;
        requestAnimationFrame(() => { container.scrollTop = 0; });
    }


    function openBibleDatabase() {
        if (bibleDb) return Promise.resolve(bibleDb);
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(dbName, BIBLE_DB_VERSION);
            request.onupgradeneeded = event => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains('store_bible')) db.createObjectStore('store_bible', { keyPath: 'id' });
                if (!db.objectStoreNames.contains(BIBLE_TRANSLATIONS_STORE)) db.createObjectStore(BIBLE_TRANSLATIONS_STORE, { keyPath: 'id' });
            };
            request.onsuccess = event => { bibleDb = event.target.result; resolve(bibleDb); };
            request.onerror = () => reject(request.error || new Error('IndexedDB Alkitab gagal dibuka.'));
        });
    }

    function bibleStore(mode = 'readonly') {
        if (!bibleDb) throw new Error('Database Alkitab belum siap.');
        return bibleDb.transaction(BIBLE_TRANSLATIONS_STORE, mode).objectStore(BIBLE_TRANSLATIONS_STORE);
    }

    function slugifyBibleId(value) {
        const slug = String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
            .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
        return slug || `translation-${Date.now()}`;
    }

    function titleFromFilename(filename) {
        return String(filename || 'Terjemahan Alkitab').replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ')
            .replace(/\b\w/g, char => char.toUpperCase()).trim();
    }

    function inferBibleCode(name, fallback = '') {
        const preferred = String(fallback || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
        if (preferred) return preferred;
        const words = String(name || '').trim().split(/\s+/).filter(Boolean);
        if (words.length > 1) return words.map(word => word[0]).join('').toUpperCase().slice(0, 8);
        return String(name || 'BIBLE').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8) || 'BIBLE';
    }

    function parseBibleVerseReference(value) {
        const normalized = String(value ?? '')
            .trim()
            .replace(/[–—−]/g, '-')
            .replace(/\s+/g, '');
        const match = normalized.match(/^(\d+)(?:-(\d+))?$/);
        if (!match) return null;

        const start = Number(match[1]);
        const end = Number(match[2] || match[1]);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) return null;

        return {
            label: start === end ? String(start) : `${start}-${end}`,
            start,
            end
        };
    }

    function getBibleVerseRange(verse) {
        const parsed = parseBibleVerseReference(
            verse?.verse ?? verse?.ayat ?? verse?.verse_label ?? verse?.nomor_ayat ?? verse
        );
        if (parsed) return parsed;

        const start = Number(verse?.verse_start);
        const end = Number(verse?.verse_end ?? verse?.verse_start);
        if (Number.isInteger(start) && Number.isInteger(end) && start > 0 && end >= start) {
            return { label: start === end ? String(start) : `${start}-${end}`, start, end };
        }
        return null;
    }

    function bibleVerseContains(verse, requestedVerse) {
        const range = getBibleVerseRange(verse);
        const requested = Number(requestedVerse);
        return Boolean(range && Number.isInteger(requested) && requested >= range.start && requested <= range.end);
    }

    function bibleVerseOverlaps(verse, requestedStart, requestedEnd = requestedStart) {
        const range = getBibleVerseRange(verse);
        const start = Number(requestedStart);
        const end = Number(requestedEnd);
        return Boolean(range && Number.isInteger(start) && Number.isInteger(end) && range.start <= end && range.end >= start);
    }

    function sameBibleVerseReference(first, second) {
        const a = getBibleVerseRange(first);
        const b = getBibleVerseRange(second);
        return Boolean(a && b && a.start === b.start && a.end === b.end);
    }

    function flattenNestedBibleJson(rawBible) {
        if (!rawBible || typeof rawBible !== 'object' || Array.isArray(rawBible)) return [];

        const flattened = [];
        Object.entries(rawBible).forEach(([bookName, chapters]) => {
            if (!chapters || typeof chapters !== 'object' || Array.isArray(chapters)) return;

            Object.entries(chapters).forEach(([chapterKey, verses]) => {
                const chapter = Number(chapterKey);
                if (!Number.isInteger(chapter) || chapter < 1 || !verses || typeof verses !== 'object' || Array.isArray(verses)) return;

                Object.entries(verses).forEach(([verseKey, verseText]) => {
                    if (verseText == null) return;
                    flattened.push({
                        book_name: bookName,
                        chapter,
                        verse: verseKey,
                        text: verseText
                    });
                });
            });
        });
        return flattened;
    }

    function extractBibleVerseEntries(parsed) {
        if (Array.isArray(parsed)) return parsed;
        if (!parsed || typeof parsed !== 'object') return [];

        const arrayCandidates = [parsed.verses, parsed.data, parsed.entries];
        for (const candidate of arrayCandidates) {
            if (Array.isArray(candidate)) return candidate;
        }

        const nestedCandidates = [parsed.books, parsed.bible, parsed.scripture, parsed.data, parsed];
        for (const candidate of nestedCandidates) {
            const flattened = flattenNestedBibleJson(candidate);
            if (flattened.length) return flattened;
        }
        return [];
    }

    function sortBibleVerses(verses) {
        const bookOrder = new Map();
        verses.forEach(verse => {
            if (!bookOrder.has(verse.book_name)) bookOrder.set(verse.book_name, bookOrder.size);
        });

        return verses
            .map((verse, index) => ({ verse, index }))
            .sort((a, b) => {
                const bookDiff = bookOrder.get(a.verse.book_name) - bookOrder.get(b.verse.book_name);
                if (bookDiff) return bookDiff;

                const chapterDiff = a.verse.chapter - b.verse.chapter;
                if (chapterDiff) return chapterDiff;

                const aRange = getBibleVerseRange(a.verse);
                const bRange = getBibleVerseRange(b.verse);
                const startDiff = (aRange?.start ?? Number.MAX_SAFE_INTEGER) - (bRange?.start ?? Number.MAX_SAFE_INTEGER);
                if (startDiff) return startDiff;

                const endDiff = (aRange?.end ?? Number.MAX_SAFE_INTEGER) - (bRange?.end ?? Number.MAX_SAFE_INTEGER);
                return endDiff || a.index - b.index;
            })
            .map(item => item.verse);
    }

    function normalizeBibleVerses(rawVerses) {
        if (!Array.isArray(rawVerses)) return [];

        let skippedCount = 0;
        const normalized = rawVerses.map(item => {
            const bookName = item?.book_name ?? item?.bookName ?? item?.book ?? item?.kitab ?? item?.nama_kitab;
            const chapter = Number(item?.chapter ?? item?.pasal);
            const verseRange = getBibleVerseRange(item);
            const verseText = item?.text ?? item?.teks ?? item?.content;
            const cleanBookName = String(bookName ?? '').trim();
            const cleanText = String(verseText ?? '').trim();

            // Firebase rules produksi menolak ayat kosong. Entri kosong atau rusak dilewati,
            // sehingga satu entri bermasalah tidak menggagalkan seluruh unggahan atomik.
            if (!cleanBookName || !Number.isInteger(chapter) || chapter < 1 || !verseRange || !cleanText) {
                skippedCount++;
                return null;
            }

            return {
                book_name: cleanBookName,
                chapter,
                verse: verseRange.label,
                verse_start: verseRange.start,
                verse_end: verseRange.end,
                text: cleanText
            };
        }).filter(Boolean);

        if (skippedCount > 0) {
            console.warn(`[Bible Import] ${skippedCount} entri kosong atau tidak valid dilewati sebelum disimpan.`);
        }

        return sortBibleVerses(normalized);
    }

    function getActiveBibleLabel() {
        return activeBibleMeta ? (activeBibleMeta.shortName || activeBibleMeta.name || '') : '';
    }

    function getActiveBibleDisplayName() {
        if (!activeBibleMeta) return '';
        const name = String(activeBibleMeta.name || '').trim();
        const code = String(activeBibleMeta.shortName || '').trim();
        if (name && code && name.toLocaleLowerCase('id-ID') !== code.toLocaleLowerCase('id-ID')) {
            return `${name} (${code})`;
        }
        return name || code;
    }

    function sanitizeBibleRecordForIndexedDB(record) {
        const source=sanitizeFirestoreValuesForIndexedDB(record||{});
        return {id:String(source.id||''),name:String(source.name||''),shortName:String(source.shortName||''),language:String(source.language||'id'),sourceFile:String(source.sourceFile||''),verseCount:Number(source.verseCount||source.data?.length||0),activeVersion:String(source.activeVersion||''),createdAt:timestampToMillis(source.createdAt),updatedAt:timestampToMillis(source.updatedAt),cloudUpdatedAt:timestampToMillis(source.cloudUpdatedAt),data:Array.isArray(source.data)?source.data:[]};
    }

    function saveBibleTranslationToIndexedDB(record) {
        return new Promise((resolve, reject) => {
            try {
                const safeRecord = sanitizeBibleRecordForIndexedDB(record);
                const req = bibleStore('readwrite').put(safeRecord);
                req.onsuccess = () => resolve(safeRecord);
                req.onerror = () => reject(req.error || new Error('Terjemahan gagal disimpan.'));
            } catch (error) { reject(error); }
        });
    }


    function getBibleTranslationFromIndexedDB(id) {
        return new Promise((resolve, reject) => {
            try {
                const req = bibleStore().get(id);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error || new Error('Cache Alkitab gagal dibaca.'));
            } catch (error) { reject(error); }
        });
    }

    function deleteBibleTranslationFromIndexedDB(id) {
        return new Promise((resolve, reject) => {
            const req = bibleStore('readwrite').delete(id);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error || new Error('Cache Alkitab gagal dihapus.'));
        });
    }

    function getAllBibleTranslationsFromIndexedDB() {
        return new Promise((resolve, reject) => {
            const req = bibleStore().getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error || new Error('Cache Alkitab gagal dibaca.'));
        });
    }

    // Parser impor lagu TXT/JSON digunakan oleh kontrol unggah Bank Lagu.

    function areBibleVerseListsComplete(sourceVerses, cloudVerses) {
        const source = normalizeBibleVerses(sourceVerses);
        const cloud = normalizeBibleVerses(cloudVerses);
        if (!source.length || source.length !== cloud.length) return false;
        return source.every((verse, index) => {
            const other = cloud[index];
            return other && verse.book_name === other.book_name && verse.chapter === other.chapter &&
                verse.verse === other.verse && verse.verse_start === other.verse_start &&
                verse.verse_end === other.verse_end && verse.text === other.text;
        });
    }

    function normalizeFirebaseBibleCollection(value) {
        if (Array.isArray(value)) return value.filter(item => item != null);
        if (value && typeof value === 'object') {
            return Object.keys(value)
                .sort((a, b) => Number(a) - Number(b))
                .map(key => value[key])
                .filter(item => item != null);
        }
        return [];
    }

    async function saveBibleTranslationToSharedCloud(record) {
        if (!firebaseActive || !currentUser) throw new Error('Pengguna belum login ke cloud.');
        const id = String(record.id || '').trim();
        if (!id) throw new Error('ID terjemahan Alkitab tidak valid.');
        const cloudData = normalizeBibleVerses(Array.isArray(record.data) ? record.data : []);
        if (!cloudData.length) throw new Error('Tidak ada data ayat valid yang dapat disimpan ke Firestore.');

        if (!requireSharedLibraryManager()) throw new Error('Akun tidak memiliki izin mengelola Alkitab bersama.');
        const db = getFirestoreDB();
        const translationRef = db.collection(PRESENTER_BIBLES_COLLECTION).doc(id);
        // Setiap pembaruan ditulis sebagai versi baru. Klien yang sedang
        // membaca versi aktif lama tetap dapat berjalan sampai metadata dialihkan.
        const versionId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const versionRef = translationRef.collection('versions').doc(versionId);
        const now = Date.now();
        const createdAt = Number.isFinite(Number(record.createdAt)) && Number(record.createdAt) > 0 ? Number(record.createdAt) : now;
        const chunkItems = [];
        for (let index = 0; index < cloudData.length; index += PRESENTER_BIBLE_CHUNK_SIZE) {
            chunkItems.push({
                id: String(Math.floor(index / PRESENTER_BIBLE_CHUNK_SIZE)).padStart(4, '0'),
                chunkIndex: Math.floor(index / PRESENTER_BIBLE_CHUNK_SIZE),
                startIndex: index,
                verses: cloudData.slice(index, index + PRESENTER_BIBLE_CHUNK_SIZE)
            });
        }
        await writeFirestoreItemsInBatches(chunkItems, (batch, chunk) => {
            batch.set(versionRef.collection('chunks').doc(chunk.id), {
                chunkIndex: chunk.chunkIndex,
                startIndex: chunk.startIndex,
                verses: chunk.verses,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
        }, 20);

        // Metadata diterbitkan terakhir supaya listener lain tidak membaca terjemahan
        // sebelum semua chunk ayat tersedia.
        await translationRef.set({
            id,
            name: String(record.name || 'Terjemahan Alkitab'),
            shortName: String(record.shortName || 'BIBLE'),
            language: String(record.language || 'id'),
            sourceFile: String(record.sourceFile || ''),
            verseCount: cloudData.length,
            chunkCount: chunkItems.length,
            activeVersion: versionId,
            createdAt,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedBy: currentUser.uid,
            storageVersion: 1
        }, { merge: true });
    }

    function getBibleRepoFallbackFile(translation) {
        const identity = [
            translation?.id, translation?.shortName, translation?.sourceFile,
            translation?.name
        ].filter(Boolean).join(' ').toLowerCase();
        if (/\btb\b|terjemahan baru|indo[_ -]?tb|\.tb\b/.test(identity)) return './indo_tb.json';
        if (/\btm\b|terjemahan masa|indo[_ -]?tm|\.tm\b/.test(identity)) return './indo_tm.json';
        return '';
    }

    async function loadBibleFromRepoFallback(translation) {
        const file = getBibleRepoFallbackFile(translation);
        if (!file) return null;
        const response = await fetch(file, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`File Alkitab bawaan ${file} gagal diunduh (HTTP ${response.status}).`);
        const raw = await response.json();
        const normalized = normalizeBibleVerses(extractBibleVerseEntries(raw));
        if (!normalized.length) throw new Error(`File Alkitab bawaan ${file} tidak berisi ayat yang valid.`);
        return { data: normalized, file };
    }

    async function loadBibleTranslationData(translation) {
        if (Array.isArray(translation.data) && translation.data.length > 0) return translation.data;

        let cached = null;
        try {
            await openBibleDatabase();
        } catch (error) {
            console.warn('[Bible/IndexedDB] Database lokal tidak tersedia; lanjutkan tanpa cache.', error);
        }
        try {
            if (bibleDb) cached = await getBibleTranslationFromIndexedDB(translation.id);
        } catch (error) {
            console.warn('[Bible/IndexedDB] Cache Alkitab gagal dibaca; lanjutkan ke Firestore.', error);
        }

        const cloudVersion = timestampToMillis(translation.updatedAt || 0);
        const cacheVersion = timestampToMillis(cached?.cloudUpdatedAt || 0);
        if (cached && Array.isArray(cached.data) && cached.data.length > 0 &&
            (!cloudVersion || cacheVersion === cloudVersion)) {
            translation.data = cached.data;
            return cached.data;
        }

        let cloudError = null;
        if (firebaseActive && currentUser) {
            try {
                const translationRef = getFirestoreDB().collection(PRESENTER_BIBLES_COLLECTION).doc(translation.id);
                const chunkCollections = [];
                if (translation.activeVersion) {
                    chunkCollections.push(translationRef.collection('versions').doc(translation.activeVersion).collection('chunks'));
                }
                // Koleksi lama tetap dibaca sebagai kompatibilitas untuk data sebelum versioning.
                chunkCollections.push(translationRef.collection('chunks'));

                for (const chunksRef of chunkCollections) {
                    const snapshot = await chunksRef.orderBy('chunkIndex').get({ source: 'server' });
                    const verses = [];
                    snapshot.docs.forEach(doc => {
                        const chunk = doc.data() || {};
                        if (Array.isArray(chunk.verses)) verses.push(...chunk.verses);
                    });
                    const normalized = normalizeBibleVerses(verses);
                    const expectedVerseCount = Number(translation.verseCount || ((translation.id === 'indo_tb' || translation.id === 'indo_tm') ? 31102 : 0));
                    if (!normalized.length || (expectedVerseCount > 0 && normalized.length < expectedVerseCount)) {
                        console.warn('[Bible/Firestore] Koleksi chunk kosong/tidak lengkap; mencoba sumber berikutnya.', {
                            translationId: translation.id,
                            receivedVerses: normalized.length,
                            expectedVerses: expectedVerseCount
                        });
                        cloudError = new Error(`Chunk Firestore tidak lengkap (${normalized.length}/${expectedVerseCount || 'tidak diketahui'} ayat).`);
                        continue;
                    }

                    translation.data = normalized;
                    translation._loadSourceMessage = 'Alkitab dimuat dari Firestore.';
                    try {
                        await openBibleDatabase();
                        await saveBibleTranslationToIndexedDB({
                            ...translation, data: normalized, verseCount: normalized.length,
                            cloudUpdatedAt: cloudVersion || Date.now()
                        });
                    } catch (storageError) {
                        console.warn('[Bible/IndexedDB] Gagal menyimpan cache; ayat tetap tersedia di memori.', storageError);
                    }
                    return normalized;
                }
                cloudError = new Error('Chunk Firestore kosong atau tidak lengkap pada versi aktif maupun koleksi lama.');
            } catch (error) {
                cloudError = error;
                console.warn('[Bible/Firestore] Gagal memuat chunk cloud:', error?.code || error?.message || error);
            }
        } else {
            cloudError = new Error('Sesi Firebase belum aktif; Firestore tidak dapat diakses.');
        }

        try {
            const fallback = await loadBibleFromRepoFallback(translation);
            if (fallback?.data?.length) {
                translation.data = fallback.data;
                translation._loadSourceMessage = 'Memuat dari file Alkitab bawaan (sync cloud dilewati).';
                console.warn('[Bible/Fallback] Memakai file repo', fallback.file, 'karena Firestore tidak tersedia:', cloudError);
                try {
                    await openBibleDatabase();
                    await saveBibleTranslationToIndexedDB({
                        ...translation, data: fallback.data, verseCount: fallback.data.length,
                        cloudUpdatedAt: cloudVersion || 0
                    });
                } catch (storageError) {
                    console.warn('[Bible/IndexedDB] Cache fallback tidak tersimpan; ayat tetap tersedia di memori.', storageError);
                }
                return fallback.data;
            }
        } catch (fallbackError) {
            console.warn('[Bible/Fallback] File JSON bawaan gagal dimuat:', fallbackError);
        }

        if (cached && Array.isArray(cached.data) && cached.data.length > 0) {
            translation.data = cached.data;
            translation._loadSourceMessage = 'Memuat dari cache Alkitab lokal lama (offline).';
            console.warn('[Bible/Fallback] Menggunakan cache IndexedDB lama karena sumber cloud/repo gagal:', cloudError);
            return cached.data;
        }

        throw new Error(`Alkitab tidak dapat dimuat. Cloud: ${cloudError?.code || cloudError?.message || 'tidak tersedia'}; file bawaan/cache lokal juga tidak tersedia.`);
    }

    function getBuiltinBibleTranslationMetadata() {
        return [
            { id: 'indo_tb', name: 'Terjemahan Baru', shortName: 'TB', language: 'id', sourceFile: 'indo_tb.json', verseCount: 31102, activeVersion: '', createdAt: 0, updatedAt: 0, cloudUpdatedAt: 0 },
            { id: 'indo_tm', name: 'Terjemahan Lama', shortName: 'TM', language: 'id', sourceFile: 'indo_tm.json', verseCount: 31102, activeVersion: '', createdAt: 0, updatedAt: 0, cloudUpdatedAt: 0 }
        ];
    }

    async function applySharedBibleMetadata(rawMeta, preferredId = '') {
        await ensureBuiltinBibleTranslationsLoaded();
        const mergedById=new Map(bibleTranslations.map(item=>[item.id,{...item}]));
        const entries=Array.isArray(rawMeta)?rawMeta.map(item=>[item.id,item]):Object.entries(rawMeta||{});
        entries.forEach(([id,meta])=>{
            if(!id)return;const previous=mergedById.get(id)||{id};const next={...previous,...(meta||{}),id};
            const sameVersion=timestampToMillis(previous.updatedAt)===timestampToMillis(next.updatedAt);
            if(sameVersion&&Array.isArray(previous.data)&&previous.data.length)next.data=previous.data;else delete next.data;
            mergedById.set(id,next);
        });
        getBuiltinBibleTranslationMetadata().forEach(builtin=>{
            if(!mergedById.has(builtin.id))mergedById.set(builtin.id,{...builtin});
            else mergedById.set(builtin.id,{...builtin,...mergedById.get(builtin.id)});
        });
        bibleTranslations=Array.from(mergedById.values()).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'id'));
        refreshBibleTranslationControls();refreshAssistantBibleTranslations();
        const targetId=(preferredId&&bibleTranslations.some(item=>item.id===preferredId)?preferredId:'')||
            (bibleTranslations.some(item=>item.id===activeBibleTranslationId)?activeBibleTranslationId:'')||
            (bibleTranslations.some(item=>item.id==='indo_tb')?'indo_tb':'')||bibleTranslations[0]?.id||'';
        if(targetId)await changeBibleTranslation(targetId,{silent:true});
        else{clearActiveBibleTranslation();const statusEl=document.getElementById('bible-upload-status');if(statusEl)statusEl.textContent='Bank Alkitab bersama dan file Alkitab bawaan tidak tersedia.';}
    }

    function startSharedBibleMetadataSync() {
        if (!firebaseActive || !currentUser) return;
        const unsubscribe = getFirestoreDB().collection(PRESENTER_BIBLES_COLLECTION).onSnapshot(async snapshot => {
            try {
                let resolvedSnapshot = snapshot;
                if (snapshot.metadata?.fromCache && snapshot.empty) {
                    console.warn('[Bible/Firestore] Snapshot metadata kosong berasal dari cache lokal; menunggu data server.');
                    try {
                        resolvedSnapshot = await getFirestoreDB().collection(PRESENTER_BIBLES_COLLECTION).get({ source: 'server' });
                    } catch (serverError) {
                        console.warn('[Bible/Firestore] Pembacaan metadata server gagal; memakai pilihan TB/TM dari repository.', serverError);
                        await applySharedBibleMetadata([], activeBibleTranslationId || 'indo_tb');
                        return;
                    }
                }
                const meta = resolvedSnapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() || {}) }));
                if (!meta.length) console.warn('[Bible/Firestore] Metadata cloud kosong; TB/TM bawaan repository tetap ditampilkan.');
                await applySharedBibleMetadata(meta);
                refreshAssistantBibleTranslations();
            } catch (error) {
                console.error('Metadata Alkitab Firestore gagal diterapkan.', error);
                showToast('Firestore Error', `Metadata Alkitab gagal dimuat: ${error.message}`, 'error');
                refreshAssistantBibleTranslations();
            }
        }, async error => {
            console.warn('[Bible/Firestore] Listener metadata gagal; aktifkan daftar TB/TM bawaan:', error);
            showToast('Firestore Error', `Metadata cloud gagal dibaca. Mencoba file Alkitab bawaan. (${error.code || error.message})`, 'warning');
            try {
                await applySharedBibleMetadata([], activeBibleTranslationId || 'indo_tb');
            } catch (fallbackError) {
                console.error('[Bible/Fallback] Gagal mengaktifkan metadata TB/TM bawaan.', fallbackError);
            }
        });
        firestoreListeners.push(unsubscribe);
    }

    async function loadSharedBibleMetadataOnce(preferredId = '') {
        if (!firebaseActive || !currentUser) return loadBibleFromIndexedDB(preferredId);
        try {
            const snapshot = await getFirestoreDB().collection(PRESENTER_BIBLES_COLLECTION).get({ source: 'server' });
            const meta = snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() || {}) }));
            if (!meta.length) console.warn('[Bible/Firestore] Metadata cloud kosong; menggunakan daftar TB/TM bawaan.');
            await applySharedBibleMetadata(meta, preferredId);
        } catch (error) {
            console.warn('[Bible/Firestore] Gagal memuat metadata bersama; lanjutkan dengan file repository.', error);
            await applySharedBibleMetadata([], preferredId || activeBibleTranslationId || 'indo_tb');
        }
    }

    async function migrateLocalBiblesToSharedCloud(user) {
        try {
            await openBibleDatabase();
            await migrateLegacyBibleIfNeeded();
            const localTranslations = await getAllBibleTranslationsFromIndexedDB();
            const db = getFirestoreDB();
            for (const record of localTranslations) {
                if (!record?.id || !Array.isArray(record.data) || !record.data.length) continue;
                if (record.id === 'indo_tb' || record.id === 'indo_tm') continue;
                const translationRef = db.collection(PRESENTER_BIBLES_COLLECTION).doc(record.id);
                const metaSnapshot = await translationRef.get();
                const existingMeta = metaSnapshot.exists ? (metaSnapshot.data() || {}) : {};
                const chunkRef = existingMeta.activeVersion
                    ? translationRef.collection('versions').doc(existingMeta.activeVersion).collection('chunks')
                    : translationRef.collection('chunks');
                const chunkSnapshot = await chunkRef.limit(1).get();
                if (metaSnapshot.exists && !chunkSnapshot.empty) continue;
                // Cache yang berasal dari cloud lama tetap dapat menjadi sumber migrasi.
                await saveBibleTranslationToSharedCloud(record);
            }
        } catch (error) {
            console.warn('Migrasi Alkitab lokal ke Firestore belum selesai.', error);
        }
    }

    async function migrateLegacyBibleIfNeeded() {
        if (!bibleDb.objectStoreNames.contains('store_bible')) return;
        const count = await new Promise((resolve, reject) => {
            const req = bibleStore().count(); req.onsuccess = () => resolve(req.result || 0); req.onerror = () => reject(req.error);
        });
        if (count > 0) return;
        const legacy = await new Promise((resolve, reject) => {
            const req = bibleDb.transaction('store_bible', 'readonly').objectStore('store_bible').get(1);
            req.onsuccess = () => resolve(req.result || null); req.onerror = () => reject(req.error);
        });
        const verses = normalizeBibleVerses(legacy?.data);
        if (!verses.length) return;
        const record = { id: 'legacy-bible', name: 'Alkitab Tersimpan Sebelumnya', shortName: 'LEGACY', language: 'id', sourceFile: 'legacy-indexeddb', verseCount: verses.length, data: verses, createdAt: Date.now(), updatedAt: Date.now() };
        await saveBibleTranslationToIndexedDB(record);
        activeBibleTranslationId = record.id;
        localStorage.setItem('activeBibleTranslationId', record.id);
    }

    async function loadBibleFromIndexedDB(preferredId = '') {
        const statusEl = document.getElementById('bible-upload-status');
        try {
            await openBibleDatabase();
            await migrateLegacyBibleIfNeeded();
            await ensureBuiltinBibleTranslationsLoaded();
            bibleTranslations = await new Promise((resolve, reject) => {
                const req = bibleStore().getAll(); req.onsuccess = () => resolve(req.result || []); req.onerror = () => reject(req.error);
            });
            bibleTranslations.sort((a, b) => String(a.name).localeCompare(String(b.name), 'id'));
            refreshBibleTranslationControls();
            const targetId = preferredId || activeBibleTranslationId || bibleTranslations[0]?.id || '';
            if (targetId) await changeBibleTranslation(targetId, { silent: true });
            else {
                clearActiveBibleTranslation();
                if (statusEl) statusEl.innerHTML = '<span class="text-amber-500">Belum ada terjemahan. Silakan upload file JSON.</span>';
            }
        } catch (error) {
            console.warn('[Bible/IndexedDB] Startup cache lokal tidak tersedia; beralih ke JSON bawaan repository.', error);
            try {
                const fallbackId = preferredId || activeBibleTranslationId || 'indo_tb';
                await applySharedBibleMetadata(getBuiltinBibleTranslationMetadata(), fallbackId);
            } catch (fallbackError) {
                console.error('[Bible/Fallback] Startup Alkitab dari JSON bawaan juga gagal.', fallbackError);
                if (statusEl) statusEl.textContent = `Cache lokal tidak tersedia dan file Alkitab bawaan gagal dimuat: ${fallbackError.message}`;
                showToast('Alkitab Gagal Dimuat', fallbackError.message, 'error');
            }
        }
    }

    function refreshBibleTranslationControls() {
        const select = document.getElementById('bible-translation-select');
        const deleteBtn = document.getElementById('delete-active-bible-btn');
        if (!select) return;
        select.innerHTML = '<option value="">-- Pilih terjemahan --</option>';
        bibleTranslations.forEach(translation => {
            const option = document.createElement('option');
            option.value = translation.id;
            option.textContent = `${translation.shortName ? translation.shortName + ' — ' : ''}${translation.name}`;
            select.appendChild(option);
        });
        select.value = bibleTranslations.some(item => item.id === activeBibleTranslationId) ? activeBibleTranslationId : '';
        if (deleteBtn) deleteBtn.disabled = !select.value;
    }

    function clearActiveBibleTranslation() {
        window.BIBLE_DATA = [];
        activeBibleMeta = null;
        activeBibleTranslationId = '';
        localStorage.removeItem('activeBibleTranslationId');
        const info = document.getElementById('bible-active-info');
        const bookSelect = document.getElementById('bible-book-select');
        const chapterSelect = document.getElementById('bible-chapter-select');
        const dropdown = document.getElementById('bible-dropdown-container');
        const results = document.getElementById('bible-search-results');
        if (info) info.textContent = 'Upload file JSON terjemahan melalui menu Sistem.';
        if (bookSelect) bookSelect.innerHTML = '<option value="">-- Pilih Kitab --</option>';
        if (chapterSelect) { chapterSelect.innerHTML = '<option value="">-- Pasal --</option>'; chapterSelect.disabled = true; }
        if (dropdown) dropdown.classList.add('hidden');
        if (results) results.innerHTML = '<p class="text-amber-500 italic p-2 text-center">Belum ada terjemahan Alkitab aktif.</p>';
        refreshBibleTranslationControls();
    }

    async function changeBibleTranslation(id, options = {}) {
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            sendWppRemoteCommand('SELECT_BIBLE_TRANSLATION', { translationId: String(id || '') });
            return;
        }
        const translation = bibleTranslations.find(item => item.id === id);
        if (!translation) { clearActiveBibleTranslation(); return; }

        const loadToken = ++bibleTranslationLoadToken;
        window.BIBLE_DATA = [];
        activeBibleMeta = null;
        activeBibleTranslationId = translation.id;
        localStorage.setItem('activeBibleTranslationId', activeBibleTranslationId);
        const select = document.getElementById('bible-translation-select');
        const deleteBtn = document.getElementById('delete-active-bible-btn');
        const info = document.getElementById('bible-active-info');
        const statusEl = document.getElementById('bible-upload-status');
        if (select) select.value = translation.id;
        if (deleteBtn) deleteBtn.disabled = false;
        if (info) info.textContent = `Memuat ${translation.name || translation.shortName || 'terjemahan'} dari database bersama...`;
        if (statusEl) statusEl.innerHTML = '<span class="text-sky-400 font-medium">Mengunduh data ayat...</span>';

        try {
            const verses = await loadBibleTranslationData(translation);
            if (loadToken !== bibleTranslationLoadToken) return;
            activeBibleMeta = translation;
            window.BIBLE_DATA = verses;
            bibleBookChapterIndex = buildBibleNavigationIndex(verses);

            const searchInput = document.getElementById('bible-search');
            const chapterSelect = document.getElementById('bible-chapter-select');
            if (info) info.textContent = `${translation.name} (${translation.shortName}) • ${verses.length.toLocaleString('id-ID')} ayat • bersama`;
            if (statusEl) statusEl.innerHTML = translation._loadSourceMessage
                ? `<span class="text-amber-400 font-medium">${translation._loadSourceMessage}</span>`
                : `<span class="text-green-400 font-medium">Aktif: ${translation.shortName} — ${verses.length.toLocaleString('id-ID')} ayat (shared)</span>`;
            if (searchInput) searchInput.value = '';
            if (chapterSelect) { chapterSelect.innerHTML = '<option value="">-- Pasal --</option>'; chapterSelect.disabled = true; }
            populateBibleBooksDropdown();
            initBibleOnLoad();
            if (!options.silent) showToast('Terjemahan Diaktifkan', `${translation.name} (${translation.shortName}) sekarang digunakan.`, 'success');
            if (window.lucide) lucide.createIcons();
        } catch (error) {
            console.error('Terjemahan gagal dimuat.', error);
            if (info) info.textContent = `Gagal memuat ${translation.name || translation.id}`;
            if (statusEl) statusEl.innerHTML = `<span class="text-rose-400">Gagal: ${error.message}</span>`;
            showToast('Alkitab Gagal Dimuat', error.message, 'error');
        }
    }

    async function deleteActiveBibleTranslation() {
        if (firebaseActive && currentUser && !requireSharedLibraryManager()) return;
        const translation = bibleTranslations.find(item => item.id === activeBibleTranslationId);
        if (!translation) return;
        const scopeText = firebaseActive && currentUser ? 'dari Bank Alkitab bersama untuk seluruh akun' : 'dari browser ini';
        if (!(await customConfirm('Hapus Terjemahan', `Hapus ${translation.name} (${translation.shortName}) ${scopeText}?`))) return;
        try {
            if (firebaseActive && currentUser) {
                const db = getFirestoreDB();
                const translationRef = db.collection(PRESENTER_BIBLES_COLLECTION).doc(translation.id);
                const deleteChunkDocs = async collectionRef => {
                    const chunks = await collectionRef.get();
                    for (let index = 0; index < chunks.docs.length; index += 400) {
                        const batch = db.batch();
                        chunks.docs.slice(index, index + 400).forEach(doc => batch.delete(doc.ref));
                        await batch.commit();
                    }
                };
                await deleteChunkDocs(translationRef.collection('chunks'));
                const versions = await translationRef.collection('versions').get();
                for (const versionDoc of versions.docs) {
                    await deleteChunkDocs(versionDoc.ref.collection('chunks'));
                    await versionDoc.ref.delete();
                }
                await translationRef.delete();
            }
            await openBibleDatabase();
            await deleteBibleTranslationFromIndexedDB(translation.id);
            if (currentMode === 'bible') {
                currentMode = ''; activeSlides = []; activeSlideIndex = -1;
                renderQueue(); updateOperatorPreviews(); broadcastState();
            }
            bibleTranslations = bibleTranslations.filter(item => item.id !== translation.id);
            const nextId = bibleTranslations[0]?.id || '';
            activeBibleTranslationId = nextId;
            if (nextId) localStorage.setItem('activeBibleTranslationId', nextId); else localStorage.removeItem('activeBibleTranslationId');
            if (firebaseActive && currentUser) await loadSharedBibleMetadataOnce(nextId);
            else await loadBibleFromIndexedDB(nextId);
            showToast('Terjemahan Dihapus', `${translation.name} telah dihapus ${firebaseActive && currentUser ? 'dari database bersama' : ''}.`, 'warning');
        } catch (error) { showToast('Gagal Menghapus', error.message, 'error'); }
    }

    async function handleBibleUpload(event) {
        if (firebaseActive && currentUser && !requireSharedLibraryManager()) { event.target.value = ''; return; }
        const files = Array.from(event.target.files || []);
        if (!files.length) return;
        const statusEl = document.getElementById('bible-upload-status');
        const manualName = document.getElementById('bible-translation-name-input')?.value.trim() || '';
        const manualCode = document.getElementById('bible-translation-code-input')?.value.trim() || '';
        if (statusEl) statusEl.textContent = `Memproses ${files.length} file terjemahan...`;
        let successCount = 0;
        let lastSavedId = '';
        const errors = [];

        for (const file of files) {
            try {
                const parsed = JSON.parse(await file.text());
                const rawVerses = extractBibleVerseEntries(parsed);
                const verses = normalizeBibleVerses(rawVerses);
                if (!verses.length) throw new Error('Format Alkitab tidak dikenali. Gunakan array ayat atau struktur Kitab → Pasal → Ayat; nomor ayat dapat berupa 6 atau 6-7.');
                const metadata = (!Array.isArray(parsed) && parsed && typeof parsed === 'object')
                    ? (
                        (parsed.translation && typeof parsed.translation === 'object' && parsed.translation)
                        || (parsed.metadata && typeof parsed.metadata === 'object' && parsed.metadata)
                        || {}
                    )
                    : {};
                const filenameName = titleFromFilename(file.name);
                const name = (files.length === 1 && manualName)
                    || metadata.name
                    || metadata.translationName
                    || metadata.title
                    || filenameName;
                const metadataCode = metadata.code
                    || metadata.shortName
                    || metadata.shortname
                    || metadata.module
                    || '';
                const automaticCode = /\s/.test(String(metadataCode).trim()) ? '' : metadataCode;
                const shortName = inferBibleCode(
                    name,
                    (files.length === 1 && manualCode) || automaticCode
                );
                const id = slugifyBibleId(metadata.id || metadata.module || shortName || filenameName);
                const previous = bibleTranslations.find(item => item.id === id);
                const now = Date.now();
                const record = {
                    id,
                    name,
                    shortName,
                    language: metadata.language || metadata.lang || metadata.lang_short || 'id',
                    sourceFile: file.name,
                    verseCount: verses.length,
                    data: verses,
                    createdAt: previous?.createdAt || now,
                    updatedAt: now,
                    cloudUpdatedAt: 0
                };

                await openBibleDatabase();
                await saveBibleTranslationToIndexedDB(record);
                if (firebaseActive && currentUser) await saveBibleTranslationToSharedCloud(record);

                const existingIndex = bibleTranslations.findIndex(item => item.id === id);
                if (existingIndex >= 0) bibleTranslations[existingIndex] = record;
                else bibleTranslations.push(record);
                successCount++;
                lastSavedId = id;
            } catch (error) {
                console.error(`Gagal memproses ${file.name}`, error);
                errors.push(`${file.name}: ${error.message}`);
            }
        }

        event.target.value = '';
        const nameInput = document.getElementById('bible-translation-name-input');
        const codeInput = document.getElementById('bible-translation-code-input');
        if (nameInput) nameInput.value = '';
        if (codeInput) codeInput.value = '';
        if (successCount > 0) {
            if (firebaseActive && currentUser) await loadSharedBibleMetadataOnce(lastSavedId);
            else await loadBibleFromIndexedDB(lastSavedId);
            showToast('Alkitab Diperbarui', `${successCount} terjemahan berhasil disimpan ${firebaseActive && currentUser ? 'ke database bersama' : 'secara lokal'}.`, 'success');
        }
        if (errors.length) {
            if (statusEl) statusEl.textContent = `${successCount} berhasil, ${errors.length} gagal. Lihat Console untuk detail.`;
            showToast('Sebagian Gagal', errors[0], 'warning');
        }
    }

    function initBibleOnLoad() {
        const container=document.getElementById('bible-search-results');if(!container)return;container.textContent='';
        if(!Array.isArray(window.BIBLE_DATA)||!window.BIBLE_DATA.length){const empty=document.createElement('p');empty.className='text-amber-500 italic p-2 text-center';empty.textContent='Belum ada data pada terjemahan aktif.';container.appendChild(empty);return;}
        const label=getActiveBibleLabel();
        window.BIBLE_DATA.slice(0,4).forEach(v=>{
            const item=document.createElement('div');item.className='p-2 bg-gray-800/40 border border-gray-800 rounded-lg text-gray-400 text-left';
            const ref=document.createElement('div');ref.className='font-bold text-sky-500/80 text-[11px] mb-0.5';ref.textContent=String(v.book_name)+' '+v.chapter+':'+v.verse+(label?' · '+label:'');
            const text=document.createElement('div');text.className='text-[11px]';text.textContent=String(v.text||'');item.append(ref,text);container.appendChild(item);
        });
    }

    function populateBibleBooksDropdown() {
        const bookSelect = document.getElementById('bible-book-select');
        const dropdownContainer = document.getElementById('bible-dropdown-container');
        if (!bookSelect || !Array.isArray(window.BIBLE_DATA) || window.BIBLE_DATA.length === 0) {
            if (dropdownContainer) dropdownContainer.classList.add('hidden');
            return;
        }
        const books = Array.from(bibleBookChapterIndex.keys());
        bookSelect.innerHTML = '<option value="">-- Pilih Kitab --</option>';
        books.forEach(book => {
            const opt = document.createElement('option'); opt.value = book; opt.textContent = book; bookSelect.appendChild(opt);
        });
        if (dropdownContainer && books.length > 0) dropdownContainer.classList.remove('hidden');
    }

    function onBibleBookChange() {
        const bookSelect = document.getElementById('bible-book-select');
        const chapterSelect = document.getElementById('bible-chapter-select');
        if (!bookSelect || !chapterSelect || !Array.isArray(window.BIBLE_DATA)) return;
        const selectedBook = bookSelect.value;
        chapterSelect.innerHTML = '<option value="">-- Pasal --</option>';
        if (!selectedBook) { chapterSelect.disabled = true; initBibleOnLoad(); return; }
        const chapters = getBibleIndexedChapters(bibleBookChapterIndex, selectedBook);
        chapters.forEach(ch => {
            const opt=document.createElement('option'); opt.value=ch; opt.textContent=`Pasal ${ch}`; chapterSelect.appendChild(opt);
        });
        chapterSelect.disabled=false;
        const bookVerses = chapters.flatMap(chapter => getBibleIndexedChapter(bibleBookChapterIndex, selectedBook, chapter));
        renderBibleResults(bookVerses.slice(0,60));
    }

    function onBibleChapterChange() {
        const bookSelect=document.getElementById('bible-book-select');
        const chapterSelect=document.getElementById('bible-chapter-select');
        if (!bookSelect || !chapterSelect || !Array.isArray(window.BIBLE_DATA)) return;
        const selectedBook=bookSelect.value;
        const selectedChapter=Number(chapterSelect.value);
        if (!selectedBook) return;
        if (!selectedChapter) {
            const chapters = getBibleIndexedChapters(bibleBookChapterIndex, selectedBook);
            renderBibleResults(chapters.flatMap(chapter => getBibleIndexedChapter(bibleBookChapterIndex, selectedBook, chapter)).slice(0,60));
            return;
        }
        renderBibleResults(getBibleIndexedChapter(bibleBookChapterIndex, selectedBook, selectedChapter));
    }

    function searchBible() {
        const input=document.getElementById('bible-search');const query=String(input?.value||'').trim();const container=document.getElementById('bible-search-results');if(!container)return;
        if(!Array.isArray(window.BIBLE_DATA)||!window.BIBLE_DATA.length){container.textContent='Pilih atau upload terjemahan Alkitab terlebih dahulu.';return;}
        if(!query){const book=document.getElementById('bible-book-select');const chapter=document.getElementById('bible-chapter-select');if(book?.value&&chapter?.value)onBibleChapterChange();else if(book?.value)onBibleBookChange();else initBibleOnLoad();return;}
        const reference=parseBibleSearchReference(query);
        if(reference){const name=resolveBibleBookName(reference.bookQuery,Array.from(bibleBookChapterIndex.keys()));if(name){const verses=getBibleIndexedChapter(bibleBookChapterIndex,name,reference.chapter);const direct=reference.startVerse===null?verses:verses.filter(v=>bibleVerseOverlaps(v,reference.startVerse,reference.endVerse||reference.startVerse));if(direct.length){renderBibleResults(direct);return;}}}
        const normalized=normalizeBibleSearchText(query);const matches=window.BIBLE_DATA.filter(v=>normalizeBibleSearchText(v.text).includes(normalized)||normalizeBibleSearchText(v.book_name).includes(normalized)).slice(0,50);renderBibleResults(matches);
    }

    function renderBibleResults(verses) {
        const container=document.getElementById('bible-search-results');if(!container)return;container.textContent='';
        if(!Array.isArray(verses)||!verses.length){const empty=document.createElement('p');empty.className='text-gray-500 italic p-2 text-center';empty.textContent='Ayat tidak ditemukan...';container.appendChild(empty);return;}
        const label=getActiveBibleLabel();
        verses.forEach(v=>{
            const refText=String(v.book_name)+' '+v.chapter+':'+v.verse;
            const item=document.createElement('div');item.className='p-2 bg-gray-800/40 hover:bg-sky-950/30 border border-gray-800 hover:border-sky-800 rounded-lg cursor-pointer transition text-left';
            const ref=document.createElement('div');ref.className='font-bold text-sky-400 text-[11px] mb-0.5';ref.textContent=refText+(label?' · '+label:'');
            const text=document.createElement('div');text.className='text-gray-300 leading-normal text-[11px] font-medium';text.textContent=String(v.text||'');
            item.append(ref,text);item.onclick=()=>loadVerseToQueue({kitab:v.book_name,pasal:v.chapter,ayat:v.verse,verse_start:v.verse_start,verse_end:v.verse_end,referensi:refText,teks:v.text});container.appendChild(item);
        });
    }

    function buildBibleSlideReference(bookName, chapter, verse, translationLabel = '') {
        const scriptureReference = `${bookName} ${chapter}:${verse}`;
        return translationLabel ? `${scriptureReference} • ${translationLabel}` : scriptureReference;
    }

    function loadVerseToQueue(selectedItem) {
        const label=getActiveBibleLabel();
        const translationDisplay=getActiveBibleDisplayName() || label;
        const chapter=window.BIBLE_DATA.filter(v=>v.book_name===selectedItem.kitab && v.chapter===selectedItem.pasal);
        let slides;
        let selectedIndex = 0;
        if (chapter.length) {
            slides=chapter.map(v=>{
                const reference=`${v.book_name} ${v.chapter}:${v.verse}`;
                return {
                    header:`${reference}${label?` (${label})`:''}`,
                    text:v.text,
                    reference,
                    translation:label,
                    displayReference:buildBibleSlideReference(v.book_name,v.chapter,v.verse,translationDisplay)
                };
            });
            selectedIndex=chapter.findIndex(v=>sameBibleVerseReference(v,selectedItem)); if (selectedIndex<0) selectedIndex=0;
        } else {
            const reference=selectedItem.referensi;
            slides=[{
                header:`${reference}${label?` (${label})`:''}`,
                text:selectedItem.teks,
                reference,
                translation:label,
                displayReference:buildBibleSlideReference(selectedItem.kitab,selectedItem.pasal,selectedItem.ayat,translationDisplay)
            }];
        }
        const title=`Alkitab${label?` [${label}]`:''}: ${selectedItem.kitab} Pasal ${selectedItem.pasal}`;
        const subtitle=`Memuat pasal dari ${activeBibleMeta?.name||'terjemahan aktif'}. Referensi kitab, pasal, ayat, dan terjemahan akan ditampilkan pada output.`;
        if (typeof isWppRemoteDevice === 'function' && isWppRemoteDevice()) {
            wppLoadRemoteQueue('bible', title, subtitle, slides.map(slide => ({
                label: slide.header,
                text: slide.text,
                reference: slide.displayReference || slide.reference
            })), selectedIndex);
            return;
        }
        actionStates.clear=false; updateActionButtonsUI(); currentMode='bible';
        if (typeof wppActiveQueueSourceType !== 'undefined') wppActiveQueueSourceType = '';
        activeSlides=slides;
        activeSlideIndex=selectedIndex;
        document.getElementById('active-content-title').innerHTML=`<span class="w-2 h-2 rounded-full bg-sky-500"></span> ${title}`;
        document.getElementById('active-content-subtitle').textContent=subtitle;
        renderQueue(); selectSlide(activeSlideIndex);
    }