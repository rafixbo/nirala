"use strict";
const http=require("http"),fs=require("fs"),path=require("path");
const root=path.join(__dirname,"..","public");
const types={".html":"text/html",".css":"text/css",".js":"text/javascript",".json":"application/json",".svg":"image/svg+xml",".png":"image/png"};
const port=process.env.PORT||7531;
http.createServer((req,res)=>{
  let p=decodeURIComponent(req.url.split("?")[0]); if(p==="/")p="/index.html";
  const file=path.join(root,p);
  if(!file.startsWith(root)){res.writeHead(403);return res.end();}
  fs.readFile(file,(err,data)=>{
    if(err){res.writeHead(404);return res.end("not found");}
    res.writeHead(200,{"Content-Type":types[path.extname(file)]||"application/octet-stream"});
    res.end(data);
  });
}).listen(port,"127.0.0.1",()=>console.log("Nirala running locally at http://127.0.0.1:"+port));
