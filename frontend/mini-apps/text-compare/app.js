(()=> {
  "use strict";
  const $=id=>document.getElementById(id);
  let output="";
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;
  ","<":"&lt;
  ",">":"&gt;
  ",'"':"&quot;","'":"&#39;
  "}[c]));const norm=s=>{let v=s;if($("ignore-space").checked)v=v.split("\n").map(line=>line.replace(/[ \\t]+/g," ").trim()).join("\n");if($("trim").checked)v=v.split("\n").filter(x=>x.trim()).join("\n");if($("ignore-case").checked)v=v.toLocaleLowerCase("ru");return v};const lines=s=>s.split("\n");function lcs(a,b){let n=a.length,m=b.length;if(n*m>1600000)return null;let dp=Array.from({length:n+1},()=>new Uint32Array(m+1));for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i][j]=a[i]===b[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);let out=[],i=0,j=0;while(i<n||j<m){if(i<n&&j<m&&a[i]===b[j]){out.push(["same",a[i],i+1,j+1]);i++;j++}else if(j<m&&(i===n||dp[i][j+1]>=dp[i+1][j])){out.push(["add",b[j],null,j+1]);j++}else{out.push(["del",a[i],i+1,null]);i++}}return out}function renderChangedLine(text,kind,other=""){if(kind==="same")return esc(text);let a=[...text],b=[...other],p=0,s=0;while(p<a.length&&p<b.length&&a[p]===b[p])p++;while(s<a.length-p&&s<b.length-p&&a[a.length-1-s]===b[b.length-1-s])s++;return esc(a.slice(0,p).join(""))+'<span class="char-change '+(kind==="add"?"char-added":"char-removed")+'">'+esc(a.slice(p,a.length-s).join(""))+'</span>'+esc(a.slice(a.length-s).join(""))}function compare(){let a=lines(norm($("left").value)),b=lines(norm($("right").value)),rows=lcs(a,b);if(!rows){$("diff").innerHTML='<div class="placeholder">Тексты слишком большие для точного построчного сравнения. Разделите их на меньшие фрагменты (до примерно 1600² ячеек алгоритма).</div>';return}let add=rows.filter(x=>x[0]==="add").length,del=rows.filter(x=>x[0]==="del").length,same=rows.filter(x=>x[0]==="same").length;$("stats").innerHTML='<div><small>Добавлено строк</small><b class="added">'+add+'</b></div><div><small>Удалено строк</small><b class="removed">'+del+'</b></div><div><small>Без изменений</small><b>'+same+'</b></div><div><small>Изменения</small><b>'+(add+del?"Найдены":"Нет различий")+'</b></div>';output=rows.map(x=>(x[0]==="add"?"+ ":x[0]==="del"?"- ":" ")+x[1]).join("\n");if($("view").value==="unified")$("diff").innerHTML=rows.map((x,i)=>'<div class="diff-row '+x[0]+'"><span class="num">'+(i+1)+'</span><span class="mark">'+(x[0]==="add"?"+":x[0]==="del"?"−":" ")+'</span><span>'+renderChangedLine(x[1],x[0])+'</span></div>').join("");else{let left=rows.filter(x=>x[0]!=="add"),right=rows.filter(x=>x[0]!=="del");$("diff").innerHTML='<div style="display:grid;
  grid-template-columns:1fr 1fr"><div>'+left.map((x,i)=>'<div class="diff-row '+x[0]+'"><span class="num">'+(x[2]||"")+'</span><span class="mark">'+(x[0]==="del"?"−":" ")+'</span><span>'+renderChangedLine(x[1],x[0],left[i]?.[1]||"") +'</span></div>').join("")+'</div><div>'+right.map((x,i)=>'<div class="diff-row '+x[0]+'"><span class="num">'+(x[3]||"")+'</span><span class="mark">'+(x[0]==="add"?"+":" ")+'</span><span>'+renderChangedLine(x[1],x[0],left[i]?.[1]||"") +'</span></div>').join("")+'</div></div>'};$("status").textContent="Сравнение завершено"}["left","right"].forEach(id=>{const el=$(id);const sync=()=>{const line=el.value.slice(0,el.selectionStart).split("\\n").length;document.querySelectorAll(".diff-row.is-current").forEach(x=>x.classList.remove("is-current"));document.querySelectorAll(".diff-row[data-line=\\""+line+"\\"]").forEach(x=>x.classList.add("is-current"))};el.addEventListener("input",()=>{$(id+"-count").textContent=lines(el.value).length+" строк";compare();sync()});el.addEventListener("pointermove",sync);el.addEventListener("keyup",sync)});["ignore-space","ignore-case","trim","view"].forEach(id=>$(id).addEventListener("change",compare));$("diff").addEventListener("pointerover",e=>{let row=e.target.closest(".diff-row");if(!row)return;document.querySelectorAll(".diff-row.is-current").forEach(x=>x.classList.remove("is-current"));document.querySelectorAll(".diff-row[data-line=\""+row.dataset.line+"\"]").forEach(x=>x.classList.add("is-current"))
});
$("swap").onclick=()=> {
  let a=$("left").value;
  $("left").value=$("right").value;
  $("right").value=a;
  compare()
};
$("clear").onclick=()=> {
  $("left").value=$("right").value="";
  $("diff").innerHTML='<div class="placeholder">Вставьте две версии текста и нажмите «Сравнить текст».</div>';
  output="";
  $("status").textContent="Очищено"
};
$("sample").onclick=()=> {
  $("left").value="FinMaster — учёт заказов\nБыстрые заметки\nСравнение текста\nАвтосохранение";
  $("right").value="FinMaster — учёт заказов и задач\nБыстрые заметки\nСравнение текста\nИстория действий\nАвтосохранение";
  compare()
};
document.querySelectorAll("[data-copy]").forEach(b=>b.onclick=async()=> {
  try {
    $(b.dataset.copy).focus();
    await navigator.clipboard.readText().then(t=>$(b.dataset.copy).value=t);
    $("status").textContent="Текст вставлен"
  } catch {
    $("status").textContent="Разрешите доступ к буферу обмена"
  }
});
$("copy-result").onclick=async()=> {
  try {
    await navigator.clipboard.writeText(output);
    $("status").textContent="Diff скопирован"
  } catch {
    $("status").textContent="Буфер обмена недоступен"
  }
};
$("download").onclick=()=> {
  let a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([output],
   {
    type:"text/plain;charset=utf-8"
  }));
  a.download="text-diff.txt";
  a.click();
  URL.revokeObjectURL(a.href)
};
$("left-count").textContent=$("right-count").textContent="0 строк";
["left",
"right"].forEach(id=>$(id).oninput=()=> {
  $(id+"-count").textContent=lines($(id).value).length+" строк"
});
})();
